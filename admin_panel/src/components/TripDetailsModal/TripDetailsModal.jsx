import React, { useState, useEffect } from 'react';
import { X, Bus, Users, Activity, AlertTriangle, Contact } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import SafetyScoreBadge from '../SafetyScoreBadge/SafetyScoreBadge';
import AlertRateBadge from '../MetricsBadges/AlertRateBadge';
import RiskScoreBadge from '../MetricsBadges/RiskScoreBadge';
import './TripDetailsModal.css';

export default function TripDetailsModal({ trip, onClose }) {
  const [loading, setLoading] = useState(true);
  const [details, setDetails] = useState(null);
  const [currentStatus, setCurrentStatus] = useState(trip?.trip_status || 'ACTIVE');
  const [drivers, setDrivers] = useState([]);
  const [driverSelectValue, setDriverSelectValue] = useState('');
  const [savingDriver, setSavingDriver] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (trip && trip.id) {
      setCurrentStatus(trip.trip_status || 'ACTIVE');
      setErrorMsg('');
      setLoading(true);
      adminApi.fetchTripDetails(trip.id).then((res) => {
        setDetails(res);
        setDriverSelectValue(res?.trip?.driver_id || '');
        setLoading(false);
      });
      adminApi.fetchDrivers().then((data) => setDrivers(data || []));
    }
  }, [trip?.id]);

  const handleAssignDriver = async () => {
    if (!trip || !trip.id) return;
    setErrorMsg('');
    setSavingDriver(true);
    const res = await adminApi.assignDriverToTrip(trip.id, driverSelectValue || null);
    if (res && !res.error) {
      const refreshed = await adminApi.fetchTripDetails(trip.id);
      setDetails(refreshed);
    } else {
      setErrorMsg(res?.error || 'Failed to assign driver. Please try again.');
      // Revert the dropdown to the last confirmed value since the save failed.
      setDriverSelectValue(details?.trip?.driver_id || '');
    }
    setSavingDriver(false);
  };

  const handleMarkCompleted = async () => {
    if (!trip || !trip.id) return;
    if (!window.confirm('Are you sure you want to mark this trip as COMPLETED?')) return;
    setErrorMsg('');
    const res = await adminApi.updateTripStatus(trip.id, 'COMPLETED');
    if (res && !res.error) {
      setCurrentStatus('COMPLETED');
      trip.trip_status = 'COMPLETED';
      if (res.trip_end_time) trip.trip_end_time = res.trip_end_time;
    } else {
      setErrorMsg(res?.error || 'Failed to end trip. Please try again.');
    }
  };

  const handleCancelTrip = async () => {
    if (!trip || !trip.id) return;
    if (!window.confirm('Are you sure you want to cancel this trip?')) return;
    setErrorMsg('');
    const res = await adminApi.updateTripStatus(trip.id, 'CANCELLED');
    if (res && !res.error) {
      setCurrentStatus('CANCELLED');
      trip.trip_status = 'CANCELLED';
    } else {
      setErrorMsg(res?.error || 'Failed to cancel trip. Please try again.');
    }
  };

  if (!trip) return null;

  const formatDate = (isoStr) => {
    if (!isoStr) return 'N/A';
    const d = new Date(isoStr);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const getStatusBadgeClass = (status) => {
    switch (status) {
      case 'ACTIVE': return 'badge-safe';
      case 'COMPLETED': return 'badge-secondary';
      case 'CANCELLED': return 'badge-danger';
      default: return 'badge-warning';
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="modal-title">{trip.route_name || 'Trip Details'}</div>
            <div className="modal-subtitle">Vehicle ID: {trip.vehicle_id} • ID: {trip.id}</div>
          </div>
          <button className="modal-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {errorMsg && (
            <div className="form-error-alert" style={{ marginBottom: '4px' }}>
              {errorMsg}
            </div>
          )}
          {/* Trip Summary Card */}
          <div className="details-grid">
            <div className="detail-item">
              <span className="detail-label">Status</span>
              <span className="detail-value" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span className={`badge ${getStatusBadgeClass(currentStatus)}`}>
                  {currentStatus}
                </span>
                {currentStatus === 'ACTIVE' && (
                  <button
                    onClick={handleMarkCompleted}
                    style={{
                      padding: '3px 10px',
                      fontSize: '0.75rem',
                      borderRadius: '4px',
                      border: '1px solid #10b981',
                      background: 'rgba(16, 185, 129, 0.1)',
                      color: '#10b981',
                      cursor: 'pointer',
                      fontWeight: '600'
                    }}
                  >
                    End Trip
                  </button>
                )}
                {(currentStatus === 'ACTIVE' || currentStatus === 'PENDING') && (
                  <button
                    onClick={handleCancelTrip}
                    style={{
                      padding: '3px 10px',
                      fontSize: '0.75rem',
                      borderRadius: '4px',
                      border: '1px solid #ef4444',
                      background: 'rgba(239, 68, 68, 0.1)',
                      color: '#ef4444',
                      cursor: 'pointer',
                      fontWeight: '600'
                    }}
                  >
                    Cancel Trip
                  </button>
                )}
              </span>
            </div>
            <div className="detail-item">
              <span className="detail-label">Start Time</span>
              <span className="detail-value">{formatDate(trip.trip_start_time)}</span>
            </div>
            <div className="detail-item">
              <span className="detail-label">End Time</span>
              <span className="detail-value">{formatDate(trip.trip_end_time)}</span>
            </div>
            <div className="detail-item">
              <span className="detail-label">Created At</span>
              <span className="detail-value">{formatDate(trip.created_at)}</span>
            </div>
            <div className="detail-item">
              <span className="detail-label">
                <Contact size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                Assigned Driver
              </span>
              <span className="detail-value" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <select
                  className="form-select"
                  style={{ padding: '4px 8px', fontSize: '0.8rem', maxWidth: '220px' }}
                  value={driverSelectValue}
                  onChange={(e) => setDriverSelectValue(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {drivers.map((d) => {
                    const busyElsewhere = d.active_trip && d.active_trip.id !== trip.id;
                    return (
                      <option key={d.id} value={d.id} disabled={!!busyElsewhere}>
                        {d.full_name}{busyElsewhere ? ` — Busy (${d.active_trip.vehicle_id})` : ''}
                      </option>
                    );
                  })}
                </select>
                <button
                  onClick={handleAssignDriver}
                  disabled={savingDriver || driverSelectValue === (details?.trip?.driver_id || '')}
                  style={{
                    padding: '3px 10px',
                    fontSize: '0.75rem',
                    borderRadius: '4px',
                    border: '1px solid #3b82f6',
                    background: 'rgba(59, 130, 246, 0.1)',
                    color: '#3b82f6',
                    cursor: 'pointer',
                    fontWeight: '600'
                  }}
                >
                  {savingDriver ? 'Saving...' : 'Save'}
                </button>
              </span>
            </div>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
              Loading trip details...
            </div>
          ) : (
            <>
              {/* Manifest Passengers Section */}
              <div>
                <div className="section-heading">
                  <Users size={18} color="#3b82f6" />
                  Passenger Ticket Records ({details?.manifest?.length || 0})
                </div>
                {details?.manifest && details.manifest.length > 0 ? (
                  <table className="modal-table">
                    <thead>
                      <tr>
                        <th>Passenger Name</th>
                        <th>PNR Number</th>
                        <th>Ticket Number</th>
                        <th>Serial Number</th>
                      </tr>
                    </thead>
                    <tbody>
                      {details.manifest.map((m) => (
                        <tr key={m.id}>
                          <td>{m.passenger_name}</td>
                          <td>{m.pnr_number || '-'}</td>
                          <td>{m.ticket_number || '-'}</td>
                          <td>{m.serial_number || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    No passenger manifest tickets registered for this trip.
                  </div>
                )}
              </div>

              {/* Driving Session Summary */}
              {details?.sessions && details.sessions.length > 0 && (() => {
                const sess = details.sessions[0];
                const latestTelem = sess.latest_telemetry || {};
                const warnings = details?.events?.filter(e => e.status === 'WARNING').length || 0;
                const highRisks = details?.events?.filter(e => e.status === 'HIGH RISK').length || 0;
                const totalAlertsCount = sess.total_alerts ?? (warnings + highRisks);

                let durationHrs = 0;
                if (trip?.trip_start_time) {
                  const startMs = new Date(trip.trip_start_time).getTime();
                  const endMs = trip.trip_end_time ? new Date(trip.trip_end_time).getTime() : Date.now();
                  durationHrs = Math.max(0.01, (endMs - startMs) / (1000 * 60 * 60));
                }

                const computedAlertRate = latestTelem.alert_rate ?? (durationHrs > 0 ? totalAlertsCount / durationHrs : 0);
                const peakRiskScore = Math.max(
                  latestTelem.risk_score ?? 0,
                  ...(details?.events || []).map(e => e.risk_score || (e.status === 'HIGH RISK' ? 100 : e.status === 'WARNING' ? 50 : 0)),
                  0
                );

                return (
                  <div>
                    <div className="section-heading">
                      <Bus size={18} color="#06b6d4" />
                      Linked Driving Session Metrics
                    </div>
                    <div className="details-grid">
                      <div className="detail-item">
                        <span className="detail-label">Session ID</span>
                        <span className="detail-value">{sess.id}</span>
                      </div>

                      <div className="detail-item">
                        <span className="detail-label">Total Alerts</span>
                        <span className="detail-value">{totalAlertsCount}</span>
                      </div>

                      <div className="detail-item">
                        <span className="detail-label">Safety Score</span>
                        <div className="detail-value">
                          <SafetyScoreBadge
                            score={sess.safety_score ?? 100}
                            totalAlerts={totalAlertsCount}
                            warningCount={warnings}
                            highRiskCount={highRisks}
                          />
                        </div>
                      </div>

                      <div className="detail-item">
                        <span className="detail-label">Alert Rate</span>
                        <div className="detail-value">
                          <AlertRateBadge
                            alertRate={computedAlertRate}
                            totalAlerts={totalAlertsCount}
                            durationHours={durationHrs}
                          />
                        </div>
                      </div>

                      <div className="detail-item">
                        <span className="detail-label">Peak Risk Score</span>
                        <div className="detail-value">
                          <RiskScoreBadge
                            riskScore={peakRiskScore}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Telemetry Events Log */}
              <div>
                <div className="section-heading">
                  <Activity size={18} color="#f59e0b" />
                  Telemetry Events Log ({details?.events?.length || 0})
                </div>
                {details?.events && details.events.length > 0 ? (
                  <table className="modal-table">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Reason</th>
                        <th>EAR</th>
                        <th>MAR</th>
                        <th>PERCLOS</th>
                        <th>Posture</th>
                        <th>Risk Score</th>
                        <th>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {details.events.map((ev) => (
                        <tr key={ev.id}>
                          <td>
                            <span className={`badge ${ev.status === 'HIGH RISK' ? 'badge-danger' : 'badge-warning'}`}>
                              {ev.status}
                            </span>
                          </td>
                          <td>{ev.reason}</td>
                          <td>{ev.ear ?? '-'}</td>
                          <td>{ev.mar ?? '-'}</td>
                          <td>{ev.perclos ? `${ev.perclos}%` : '-'}</td>
                          <td>{ev.posture_state || 'NORMAL'}</td>
                          <td>{ev.risk_score ?? '-'}</td>
                          <td>{formatDate(ev.timestamp)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    No telemetry events recorded for this trip session yet.
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}