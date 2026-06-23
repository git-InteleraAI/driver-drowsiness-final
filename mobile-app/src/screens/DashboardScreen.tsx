import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Vibration,
  Switch,
  ActivityIndicator,
  ScrollView,
  Platform,
} from 'react-native';
import { Camera, CameraView } from 'expo-camera';
import * as Location from 'expo-location';
import { Power, Eye, Coffee, UserCheck, AlertTriangle, History, LogOut, Sliders, BarChart3 } from 'lucide-react-native';

import { sessionsApi, setAuthToken } from '../services/api';
import { DrowsinessMonitor, estimatePosture, computeEAR, computeMAR } from '../services/drowsinessDetector';

export default function DashboardScreen({ route, navigation }: { route: any; navigation: any }) {
  const { driverName, driverId } = route.params || { driverName: 'Driver', driverId: '' };

  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
  const [hasLocationPermission, setHasLocationPermission] = useState<boolean | null>(null);
  
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [vehicleId, setVehicleId] = useState('VEHICLE-777');
  const [sessionId, setSessionId] = useState<string | null>(null);
  
  // Real-time telemetry values
  const [metrics, setMetrics] = useState({
    ear: 0.28,
    mar: 0.15,
    postureState: 'NORMAL',
    status: 'NORMAL',
    reason: 'System Standby',
    bpm: 18,
    perclos: 0,
    safetyScore: 100,
    safetyGrade: 'Excellent',
    warningCount: 0,
    highRiskCount: 0,
  });

  // Simulator mode configuration (essential for testing fatigue flows in emulator/Expo Go)
  const [simMode, setSimMode] = useState(true);
  const [simEar, setSimEar] = useState(0.28);
  const [simMar, setSimMar] = useState(0.15);
  const [simPosture, setSimPosture] = useState<'NORMAL' | 'FRONT SLUMP' | 'FALLEN FORWARD'>('NORMAL');

  // Camera Mode Configuration
  const [cameraMode, setCameraMode] = useState<'RGB' | 'GRAYSCALE'>('RGB');

  // Ref holders
  const monitorRef = useRef(new DrowsinessMonitor({ fps: 5 }));
  const lastLoggedStatus = useRef('NORMAL');
  const lastLogTime = useRef(0);
  const lastLocationPushTime = useRef(0);
  const simWarningCount = useRef(0);
  const simHighRiskCount = useRef(0);
  const simStartTime = useRef(Date.now());

  // Initialize permissions
  useEffect(() => {
    (async () => {
      const cameraStatus = await Camera.requestCameraPermissionsAsync();
      setHasCameraPermission(cameraStatus.status === 'granted');

      const locationStatus = await Location.requestForegroundPermissionsAsync();
      setHasLocationPermission(locationStatus.status === 'granted');
    })();
  }, []);

  // Drive state loop (runs every 200ms for simulation, or every 1500ms for Supabase polling when monitoring)
  useEffect(() => {
    if (!isMonitoring) {
      Vibration.cancel();
      return;
    }

    let isEffectActive = true;

    if (simMode) {
      // -------------------------------------------------------------
      // 1. Simulation Mode Loop (Local Calculations)
      // -------------------------------------------------------------
      const timer = setInterval(async () => {
        let currentEar = simEar;
        let currentMar = simMar;
        let currentPosture = simPosture;

        const postureData = {
          headHeightRatio: currentPosture === 'NORMAL' ? 0.35 : currentPosture === 'FRONT SLUMP' ? 0.14 : 0.03,
          horizontalOffsetRatio: 0.02,
          yaw: 0.5,
          state: currentPosture,
        };

        const update = monitorRef.current.update({
          ear: currentEar,
          mar: currentMar,
          posture: postureData,
        });

        // Calculate simulated safety score (cumulative subtraction)
        const deductions = (simWarningCount.current * 2) + (simHighRiskCount.current * 10);
        const simScore = Math.max(0, 100 - deductions);

        let simGrade = 'Excellent';
        if (simScore >= 90) simGrade = 'Excellent';
        else if (simScore >= 75) simGrade = 'Good';
        else if (simScore >= 60) simGrade = 'Needs Attention';
        else simGrade = 'High Risk';

        setMetrics({
          ear: currentEar,
          mar: currentMar,
          postureState: currentPosture,
          status: update.status,
          reason: update.reason,
          bpm: update.bpm,
          perclos: Math.round(update.perclos),
          safetyScore: simScore,
          safetyGrade: simGrade,
          warningCount: simWarningCount.current,
          highRiskCount: simHighRiskCount.current,
        });

        if (update.status === 'HIGH RISK') {
          Vibration.vibrate([0, 400, 200, 400], true);
        } else if (update.status === 'WARNING') {
          Vibration.vibrate(300);
        } else {
          Vibration.cancel();
        }

        if (sessionId && update.status !== 'NORMAL') {
          const now = Date.now();
          const statusChanged = update.status !== lastLoggedStatus.current;
          const cooldownElapsed = now - lastLogTime.current > 10000;

          if (statusChanged || cooldownElapsed) {
            lastLoggedStatus.current = update.status;
            lastLogTime.current = now;

            if (update.status === 'WARNING') simWarningCount.current += 1;
            if (update.status === 'HIGH RISK') simHighRiskCount.current += 1;

            let latitude: number | undefined = undefined;
            let longitude: number | undefined = undefined;
            
            if (hasLocationPermission) {
              try {
                let loc = await Location.getLastKnownPositionAsync({});
                if (!loc) {
                  loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
                }
                if (loc) {
                  latitude = loc.coords.latitude;
                  longitude = loc.coords.longitude;
                }
              } catch (e) {
                console.log("Could not grab GPS coordinate:", e);
              }
            }

            try {
              await sessionsApi.logEvent({
                session_id: sessionId,
                status: update.status,
                reason: update.reason,
                ear: currentEar,
                mar: currentMar,
                latitude,
                longitude,
              });
              console.log(`[API Log] Saved ${update.status} event to Supabase.`);
            } catch (err) {
              console.error("Failed to log telemetry to server:", err);
            }
          }
        } else if (update.status === 'NORMAL') {
          lastLoggedStatus.current = 'NORMAL';
        }
      }, 200);

      return () => {
        isEffectActive = false;
        clearInterval(timer);
        Vibration.cancel();
      };
    } else {
      // -------------------------------------------------------------
      // 2. Real Sync Mode Loop (Fetch from Python system via backend)
      // -------------------------------------------------------------
      const timer = setInterval(async () => {
        if (!sessionId) return;
        try {
          const latestEvent = await sessionsApi.getLatestEvent(sessionId);
          if (!isEffectActive) return;
          if (latestEvent) {
            setMetrics({
              ear: latestEvent.ear ?? 0.0,
              mar: latestEvent.mar ?? 0.0,
              postureState: latestEvent.posture_state ?? 'NORMAL',
              status: latestEvent.status as any,
              reason: latestEvent.reason,
              bpm: metrics.bpm, // Preserve local blink calculations or default
              perclos: Math.round(latestEvent.perclos ?? 0),
              safetyScore: latestEvent.safety_score ?? 100,
              safetyGrade: latestEvent.safety_grade ?? 'Excellent',
              warningCount: latestEvent.warning_count ?? 0,
              highRiskCount: latestEvent.high_risk_count ?? 0,
            });

            // Periodically bulk-update session location (every 5 seconds)
            const now = Date.now();
            if (now - lastLocationPushTime.current >= 5000) {
              if (hasLocationPermission) {
                // Optimistically update push time to avoid overlapping calls
                lastLocationPushTime.current = now;
                try {
                  let loc = await Location.getLastKnownPositionAsync({});
                  if (!loc) {
                    loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
                  }
                  if (loc) {
                    const lat = loc.coords.latitude;
                    const lon = loc.coords.longitude;
                    await sessionsApi.updateSessionLocation(sessionId, lat, lon);
                    console.log(`[Location Sync] Successfully bulk updated GPS coordinates for session: ${sessionId} (Lat: ${lat}, Lon: ${lon})`);
                  } else {
                    console.log("[Location Sync] Could not retrieve any position (last known or current).");
                    lastLocationPushTime.current = 0;
                  }
                } catch (locErr) {
                  console.log("Could not bulk update GPS location for session:", locErr);
                  // Reset lastLocationPushTime.current on failure so next tick can try again immediately
                  lastLocationPushTime.current = 0;
                }
              }
            }

            // Trigger Vibration based on active status fetched from database
            if (latestEvent.status === 'HIGH RISK') {
              Vibration.vibrate([0, 400, 200, 400], true);
            } else if (latestEvent.status === 'WARNING') {
              Vibration.vibrate(300);
            } else {
              Vibration.cancel();
            }
          } else {
            // No telemetry logs yet (waiting for Python system to stream data)
            setMetrics(prev => ({
              ...prev,
              status: 'NORMAL',
              reason: 'Waiting for camera feed sync...',
            }));
            Vibration.cancel();
          }
        } catch (err) {
          console.error("Error polling latest telemetry from backend:", err);
        }
      }, 1500);

      return () => {
        isEffectActive = false;
        clearInterval(timer);
        Vibration.cancel();
      };
    }
  }, [isMonitoring, simMode, simEar, simMar, simPosture, sessionId, hasLocationPermission, metrics.bpm]);

  // Start drive session trigger
  const handleStartSession = async () => {
    try {
      // Prompt for location permission if not already granted
      if (!hasLocationPermission) {
        const locationStatus = await Location.requestForegroundPermissionsAsync();
        setHasLocationPermission(locationStatus.status === 'granted');
        if (locationStatus.status !== 'granted') {
          alert("GPS location permission is recommended to log coordinates during fatigue alerts.");
        }
      }

      const res = await sessionsApi.start(vehicleId);
      setSessionId(res.id);
      setIsMonitoring(true);
      monitorRef.current = new DrowsinessMonitor({ fps: 5 });
      lastLoggedStatus.current = 'NORMAL';
      lastLogTime.current = 0;
      lastLocationPushTime.current = 0;
      simWarningCount.current = 0;
      simHighRiskCount.current = 0;
      simStartTime.current = Date.now();
    } catch (err: any) {
      alert(`Could not start session: ${err.message || err}`);
    }
  };

  // Stop drive session trigger
  const handleEndSession = async () => {
    if (!sessionId) return;
    try {
      // 1. Immediately cancel local haptic feedback and disable monitoring state to stop polling
      Vibration.cancel();
      setIsMonitoring(false);
      
      const activeSessionId = sessionId;
      setSessionId(null);
      // Reset gauges
      setMetrics(prev => ({ ...prev, status: 'NORMAL', reason: 'System Standby' }));

      // 2. Perform the server call to end the session in the background
      await sessionsApi.end(activeSessionId);
    } catch (err: any) {
      console.warn(`Could not end session on backend: ${err.message || err}`);
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    navigation.replace('Login');
  };

  return (
    <View style={styles.container}>
      {/* Precision Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.driverLabel}>Active Operator</Text>
          <Text style={styles.driverName}>{driverName}</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('Reports')}>
            <BarChart3 size={20} color="#c4874a" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => navigation.navigate('History')}>
            <History size={20} color="#c4874a" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.iconBtn, styles.logoutBtn]} onPress={handleLogout}>
            <LogOut size={20} color="#ef4444" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Active Warning Banner */}
        {metrics.status !== 'NORMAL' && (
          <View style={[
            styles.alertBanner,
            metrics.status === 'HIGH RISK' ? styles.alertHigh : styles.alertWarn
          ]}>
            <AlertTriangle size={20} color="#ffffff" style={styles.alertIcon} />
            <View>
              <Text style={styles.alertTitle}>{metrics.status} ALERT</Text>
              <Text style={styles.alertText}>{metrics.reason}</Text>
            </View>
          </View>
        )}

        {/* Viewport Card */}
        <View style={styles.viewportCard}>
          <View style={styles.viewportHeader}>
            <Text style={styles.viewportTitle}>
              {isMonitoring ? 'DAS Camera ACTIVE' : 'Sensor Feed Standby'}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={[
                styles.gpsPill,
                hasLocationPermission ? styles.gpsActive : styles.gpsInactive
              ]}>
                <Text style={[
                  styles.gpsPillText,
                  hasLocationPermission ? { color: '#22c55e' } : { color: '#ef4444' }
                ]}>
                  {hasLocationPermission ? 'GPS ACTIVE' : 'GPS OFF'}
                </Text>
              </View>
              <View style={[styles.liveIndicator, isMonitoring ? styles.liveActive : styles.liveInactive, { marginLeft: 8 }]} />
            </View>
          </View>

          {/* Camera View */}
          <View style={styles.cameraFrame}>
            {!isMonitoring ? (
              <View style={styles.standbyView}>
                <Power size={48} color="#2e2c29" />
                <Text style={styles.standbyText}>ENGINE OFFLINE</Text>
              </View>
            ) : !simMode ? (
              // Real sync mode HUD
              <View style={styles.syncHudContainer}>
                <Eye size={44} color="#c4874a" style={styles.syncHudIcon} />
                <Text style={styles.syncHudTitle}>EXTERNAL CAMERA FEED SYNCED</Text>
                <Text style={styles.syncHudDesc}>Receiving real-time webcam telemetry</Text>
                <View style={styles.syncPill}>
                  <View style={styles.pulsingDot} />
                  <Text style={styles.syncPillText}>CONNECTED</Text>
                </View>
              </View>
            ) : hasCameraPermission ? (
              <>
                <CameraView style={StyleSheet.absoluteFillObject} facing="front" />
                {cameraMode === 'GRAYSCALE' && (
                  <View style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(128, 128, 128, 0.4)' }]} />
                )}
              </>
            ) : (
              <View style={styles.standbyView}>
                <Text style={styles.standbyText}>NO CAMERA PERMISSION</Text>
              </View>
            )}
            
            {/* Minimal HUD overlay lines */}
            <View style={styles.hudOverlay} pointerEvents="none">
              <View style={styles.hudBracketTL} />
              <View style={styles.hudBracketTR} />
              <View style={styles.hudBracketBL} />
              <View style={styles.hudBracketBR} />
            </View>
          </View>

          {/* Controls Bar */}
          <View style={styles.controlsBar}>
            {simMode && isMonitoring ? (
              <View style={styles.modeToggleContainer}>
                <TouchableOpacity
                  style={[styles.modeBtn, cameraMode === 'RGB' && styles.modeBtnActive]}
                  onPress={() => setCameraMode('RGB')}
                >
                  <Text style={[styles.modeBtnText, cameraMode === 'RGB' && styles.modeBtnTextActive]}>RGB</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modeBtn, cameraMode === 'GRAYSCALE' && styles.modeBtnActive]}
                  onPress={() => setCameraMode('GRAYSCALE')}
                >
                  <Text style={[styles.modeBtnText, cameraMode === 'GRAYSCALE' && styles.modeBtnTextActive]}>GRAY</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            {!isMonitoring ? (
              <TouchableOpacity style={styles.startBtn} onPress={handleStartSession}>
                <Text style={styles.startBtnText}>START MONITORING</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.stopBtn} onPress={handleEndSession}>
                <Text style={styles.stopBtnText}>STOP SYSTEM</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Safety Score Section */}
        {isMonitoring && (
          <View style={styles.safetyCard}>
            <View style={styles.safetyHeader}>
              <UserCheck size={18} color="#c4874a" />
              <Text style={styles.safetyTitle}>Driver Safety Score</Text>
            </View>
            <View style={styles.safetyBody}>
              <Text style={styles.safetyScoreText}>{metrics.safetyScore}</Text>
              <View style={styles.safetyTextGroup}>
                <Text style={[
                  styles.safetyGradeText,
                  metrics.safetyGrade === 'Excellent' || metrics.safetyGrade === 'Good' ? { color: '#22c55e' } :
                  metrics.safetyGrade === 'Needs Attention' ? { color: '#f59e0b' } : { color: '#ef4444' }
                ]}>
                  {metrics.safetyGrade}
                </Text>
                <Text style={styles.safetySubText}>Trip quality is calculated in real-time</Text>
              </View>
            </View>
            <View style={styles.safetyDivider} />
            <View style={styles.safetyStatsContainer}>
              <View style={styles.safetyStatBox}>
                <Text style={styles.safetyStatLabel}>Warnings</Text>
                <Text style={[styles.safetyStatValue, { color: '#f59e0b' }]}>{metrics.warningCount}</Text>
              </View>
              <View style={[styles.safetyStatBox, { borderLeftWidth: 1, borderColor: '#2e2c29' }]}>
                <Text style={styles.safetyStatLabel}>High Risks</Text>
                <Text style={[styles.safetyStatValue, { color: '#ef4444' }]}>{metrics.highRiskCount}</Text>
              </View>
            </View>
          </View>
        )}

        {/* Diagnostic gauges */}
        <View style={styles.telemetrySection}>
          <Text style={styles.sectionTitle}>Precision Telemetry</Text>
          
          <View style={styles.gaugesContainer}>
            {/* Eye Aspect Ratio (EAR) */}
            <View style={styles.gaugeCard}>
              <View style={styles.gaugeHeader}>
                <Eye size={16} color="#64748b" />
                <Text style={styles.gaugeLabel}>Eye Ratio (EAR)</Text>
              </View>
              <Text style={styles.gaugeValue}>{metrics.ear.toFixed(3)}</Text>
              <View style={styles.gaugeBarContainer}>
                <View style={[
                  styles.gaugeBarFill, 
                  { 
                    width: `${Math.min(metrics.ear * 250, 100)}%`,
                    backgroundColor: metrics.ear < 0.22 ? '#ef4444' : '#22c55e'
                  }
                ]} />
              </View>
              <Text style={styles.gaugeLimit}>Limit: &lt; 0.22</Text>
            </View>

            {/* Mouth Aspect Ratio (MAR) */}
            <View style={styles.gaugeCard}>
              <View style={styles.gaugeHeader}>
                <Coffee size={16} color="#64748b" />
                <Text style={styles.gaugeLabel}>Mouth Ratio (MAR)</Text>
              </View>
              <Text style={styles.gaugeValue}>{metrics.mar.toFixed(3)}</Text>
              <View style={styles.gaugeBarContainer}>
                <View style={[
                  styles.gaugeBarFill, 
                  { 
                    width: `${Math.min(metrics.mar * 200, 100)}%`,
                    backgroundColor: metrics.mar > 0.38 ? '#f59e0b' : '#22c55e'
                  }
                ]} />
              </View>
              <Text style={styles.gaugeLimit}>Limit: &gt; 0.38</Text>
            </View>
          </View>

          {/* Blink Rate & PERCLOS */}
          <View style={styles.statsRow}>
            <View style={styles.statsCard}>
              <Text style={styles.statsLabel}>Blink Frequency</Text>
              <Text style={styles.statsVal}>{metrics.bpm} /MIN</Text>
            </View>
            <View style={styles.statsCard}>
              <Text style={styles.statsLabel}>PERCLOS (5s)</Text>
              <Text style={[styles.statsVal, metrics.perclos > 15 ? {color: '#ef4444'} : null]}>
                {metrics.perclos}%
              </Text>
            </View>
            <View style={styles.statsCard}>
              <Text style={styles.statsLabel}>Posture</Text>
              <Text style={[
                styles.statsVal, 
                metrics.postureState !== 'NORMAL' ? {color: '#f59e0b', fontSize: 11} : {fontSize: 12}
              ]}>
                {metrics.postureState}
              </Text>
            </View>
          </View>
        </View>

        {/* Collapsible Simulation Panel for Emulators & Testing */}
        <View style={styles.simCard}>
          <View style={styles.simHeader}>
            <View style={styles.simHeaderTitle}>
              <Sliders size={16} color="#c4874a" />
              <Text style={styles.simTitle}>Dev Simulation Knobs</Text>
            </View>
            <Switch
              value={simMode}
              onValueChange={setSimMode}
              trackColor={{ false: '#2e2c29', true: '#c4874a44' }}
              thumbColor={simMode ? '#c4874a' : '#475569'}
            />
          </View>

          {simMode && (
            <View style={styles.simControls}>
              <Text style={styles.simWarning}>Testing mode is ACTIVE. Sliders override vision inputs.</Text>
              
              <View style={styles.sliderGroup}>
                <View style={styles.sliderLabels}>
                  <Text style={styles.sliderLabel}>Simulator EAR (Eyes)</Text>
                  <Text style={styles.sliderVal}>{simEar.toFixed(3)}</Text>
                </View>
                {/* Horizontal slider simulator */}
                <View style={styles.fakeSliderRow}>
                  <TouchableOpacity style={styles.mockBtn} onPress={() => setSimEar(Math.max(0.1, simEar - 0.02))}>
                    <Text style={styles.mockBtnText}>-</Text>
                  </TouchableOpacity>
                  <View style={styles.mockTrack}>
                    <View style={[styles.mockFill, { width: `${(simEar / 0.45) * 100}%` }]} />
                  </View>
                  <TouchableOpacity style={styles.mockBtn} onPress={() => setSimEar(Math.min(0.45, simEar + 0.02))}>
                    <Text style={styles.mockBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.presetRow}>
                  <TouchableOpacity style={styles.presetBtn} onPress={() => setSimEar(0.29)}>
                    <Text style={styles.presetBtnText}>Open (0.29)</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.presetBtn, styles.presetDanger]} onPress={() => setSimEar(0.12)}>
                    <Text style={styles.presetBtnText}>Closed (0.12)</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.sliderGroup}>
                <View style={styles.sliderLabels}>
                  <Text style={styles.sliderLabel}>Simulator MAR (Mouth)</Text>
                  <Text style={styles.sliderVal}>{simMar.toFixed(3)}</Text>
                </View>
                <View style={styles.fakeSliderRow}>
                  <TouchableOpacity style={styles.mockBtn} onPress={() => setSimMar(Math.max(0.05, simMar - 0.03))}>
                    <Text style={styles.mockBtnText}>-</Text>
                  </TouchableOpacity>
                  <View style={styles.mockTrack}>
                    <View style={[styles.mockFill, { width: `${(simMar / 0.6) * 100}%` }]} />
                  </View>
                  <TouchableOpacity style={styles.mockBtn} onPress={() => setSimMar(Math.min(0.6, simMar + 0.03))}>
                    <Text style={styles.mockBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.presetRow}>
                  <TouchableOpacity style={styles.presetBtn} onPress={() => setSimMar(0.12)}>
                    <Text style={styles.presetBtnText}>Closed (0.12)</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.presetBtn, styles.presetWarning]} onPress={() => setSimMar(0.46)}>
                    <Text style={styles.presetBtnText}>Yawn (0.46)</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.sliderGroup}>
                <Text style={styles.sliderLabel}>Simulator Posture</Text>
                <View style={styles.posturePresetRow}>
                  <TouchableOpacity 
                    style={[styles.postureBtn, simPosture === 'NORMAL' ? styles.postureBtnSelected : null]}
                    onPress={() => setSimPosture('NORMAL')}
                  >
                    <Text style={styles.postureBtnText}>Normal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[styles.postureBtn, simPosture === 'FRONT SLUMP' ? styles.postureBtnSelected : null]}
                    onPress={() => setSimPosture('FRONT SLUMP')}
                  >
                    <Text style={styles.postureBtnText}>Slump</Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[styles.postureBtn, simPosture === 'FALLEN FORWARD' ? styles.postureBtnSelected : null]}
                    onPress={() => setSimPosture('FALLEN FORWARD')}
                  >
                    <Text style={styles.postureBtnText}>Collapse</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0e0d',
    paddingTop: Platform.OS === 'ios' ? 44 : 20,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: '#1e1c1a',
  },
  driverLabel: {
    fontSize: 9,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  driverName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#f8fafc',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2e2c29',
    backgroundColor: '#161513',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  logoutBtn: {
    borderColor: '#ef444433',
  },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  alertHigh: {
    backgroundColor: '#ef4444',
  },
  alertWarn: {
    backgroundColor: '#f59e0b',
  },
  alertIcon: {
    marginRight: 12,
  },
  alertTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#ffffff',
    letterSpacing: 1,
  },
  alertText: {
    fontSize: 13,
    color: '#ffffff',
    fontWeight: '600',
  },
  viewportCard: {
    backgroundColor: '#161513',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2e2c29',
    overflow: 'hidden',
    marginBottom: 16,
  },
  viewportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: '#2e2c29',
  },
  viewportTitle: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#64748b',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  liveIndicator: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveActive: {
    backgroundColor: '#22c55e',
  },
  liveInactive: {
    backgroundColor: '#475569',
  },
  cameraFrame: {
    height: 220,
    backgroundColor: '#0f0e0d',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  standbyView: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  standbyText: {
    color: '#475569',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 3,
    marginTop: 12,
  },
  hudOverlay: {
    position: 'absolute',
    top: 20,
    bottom: 20,
    left: 20,
    right: 20,
  },
  hudBracketTL: { position: 'absolute', top: 0, left: 0, width: 15, height: 15, borderTopWidth: 1, borderLeftWidth: 1, borderColor: '#c4874a66' },
  hudBracketTR: { position: 'absolute', top: 0, right: 0, width: 15, height: 15, borderTopWidth: 1, borderRightWidth: 1, borderColor: '#c4874a66' },
  hudBracketBL: { position: 'absolute', bottom: 0, left: 0, width: 15, height: 15, borderBottomWidth: 1, borderLeftWidth: 1, borderColor: '#c4874a66' },
  hudBracketBR: { position: 'absolute', bottom: 0, right: 0, width: 15, height: 15, borderBottomWidth: 1, borderRightWidth: 1, borderColor: '#c4874a66' },
  controlsBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#1b1a18',
  },
  modeToggleContainer: {
    flexDirection: 'row',
    backgroundColor: '#0f0e0d',
    borderRadius: 6,
    padding: 2,
    borderWidth: 1,
    borderColor: '#2e2c29',
  },
  modeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
  },
  modeBtnActive: {
    backgroundColor: '#c4874a',
  },
  modeBtnText: {
    fontSize: 9,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#64748b',
    fontWeight: 'bold',
  },
  modeBtnTextActive: {
    color: '#ffffff',
  },
  startBtn: {
    backgroundColor: '#c4874a',
    borderRadius: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  startBtnText: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  stopBtn: {
    backgroundColor: '#ef4444',
    borderRadius: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  stopBtnText: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  telemetrySection: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 2,
    marginBottom: 10,
  },
  gaugesContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  gaugeCard: {
    backgroundColor: '#161513',
    width: '48%',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2e2c29',
    padding: 12,
  },
  gaugeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  gaugeLabel: {
    color: '#64748b',
    fontSize: 10,
    fontWeight: 'bold',
    marginLeft: 6,
  },
  gaugeValue: {
    color: '#f8fafc',
    fontSize: 22,
    fontWeight: 'bold',
  },
  gaugeBarContainer: {
    height: 4,
    backgroundColor: '#2e2c29',
    borderRadius: 2,
    marginVertical: 8,
    overflow: 'hidden',
  },
  gaugeBarFill: {
    height: '100%',
  },
  gaugeLimit: {
    fontSize: 9,
    color: '#475569',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statsCard: {
    backgroundColor: '#161513',
    width: '31%',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2e2c29',
    padding: 10,
    alignItems: 'center',
  },
  statsLabel: {
    fontSize: 9,
    color: '#64748b',
    fontWeight: 'bold',
    marginBottom: 4,
    textAlign: 'center',
  },
  statsVal: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#f8fafc',
  },
  simCard: {
    backgroundColor: '#161513',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#c4874a33',
    padding: 16,
    marginTop: 8,
  },
  simHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  simHeaderTitle: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  simTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#c4874a',
    marginLeft: 8,
  },
  simControls: {
    marginTop: 16,
    borderTopWidth: 1,
    borderColor: '#2e2c29',
    paddingTop: 12,
  },
  simWarning: {
    fontSize: 10,
    color: '#64748b',
    fontStyle: 'italic',
    marginBottom: 16,
  },
  sliderGroup: {
    marginBottom: 16,
  },
  sliderLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  sliderLabel: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: 'bold',
  },
  sliderVal: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#c4874a',
    fontWeight: 'bold',
  },
  fakeSliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mockBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#0f0e0d',
    borderWidth: 1,
    borderColor: '#2e2c29',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mockBtnText: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: 'bold',
  },
  mockTrack: {
    flex: 1,
    height: 6,
    backgroundColor: '#0f0e0d',
    borderRadius: 3,
    marginHorizontal: 12,
    overflow: 'hidden',
  },
  mockFill: {
    height: '100%',
    backgroundColor: '#c4874a',
  },
  presetRow: {
    flexDirection: 'row',
    marginTop: 8,
  },
  presetBtn: {
    backgroundColor: '#0f0e0d',
    borderWidth: 1,
    borderColor: '#2e2c29',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: 8,
  },
  presetBtnText: {
    color: '#94a3b8',
    fontSize: 9,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  presetWarning: {
    borderColor: '#f59e0b44',
  },
  presetDanger: {
    borderColor: '#ef444444',
  },
  posturePresetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  postureBtn: {
    backgroundColor: '#0f0e0d',
    borderWidth: 1,
    borderColor: '#2e2c29',
    borderRadius: 6,
    width: '31%',
    paddingVertical: 8,
    alignItems: 'center',
  },
  postureBtnSelected: {
    borderColor: '#c4874a',
    backgroundColor: '#c4874a22',
  },
  postureBtnText: {
    color: '#f8fafc',
    fontSize: 10,
    fontWeight: 'bold',
  },
  syncHudContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    width: '100%',
    height: '100%',
  },
  syncHudIcon: {
    marginBottom: 12,
  },
  syncHudTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#f8fafc',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textTransform: 'uppercase',
    letterSpacing: 1,
    textAlign: 'center',
    marginBottom: 6,
  },
  syncHudDesc: {
    fontSize: 10,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 16,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1b1a18',
    borderWidth: 1,
    borderColor: '#c4874a33',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  pulsingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#22c55e',
    marginRight: 6,
  },
  syncPillText: {
    fontSize: 9,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#c4874a',
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  gpsPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gpsActive: {
    backgroundColor: '#14532d33',
    borderColor: '#22c55e44',
  },
  gpsInactive: {
    backgroundColor: '#7f1d1d33',
    borderColor: '#ef444444',
  },
  gpsPillText: {
    fontSize: 8,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
  },
  safetyCard: {
    backgroundColor: '#161513',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2e2c29',
    padding: 16,
    marginBottom: 16,
  },
  safetyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  safetyTitle: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#64748b',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginLeft: 8,
  },
  safetyBody: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  safetyScoreText: {
    fontSize: 42,
    fontWeight: 'bold',
    color: '#f8fafc',
    marginRight: 16,
  },
  safetyTextGroup: {
    flex: 1,
  },
  safetyGradeText: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  safetySubText: {
    fontSize: 10,
    color: '#64748b',
  },
  safetyDivider: {
    height: 1,
    backgroundColor: '#2e2c29',
    marginVertical: 12,
  },
  safetyStatsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  safetyStatBox: {
    flex: 1,
    alignItems: 'center',
  },
  safetyStatLabel: {
    fontSize: 9,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  safetyStatValue: {
    fontSize: 18,
    fontWeight: 'bold',
  },
});
