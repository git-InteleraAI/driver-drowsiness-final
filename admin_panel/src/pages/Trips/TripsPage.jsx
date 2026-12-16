import React, { useState, useEffect } from 'react';
import { Search, Bus, Eye, PlusCircle, CheckCircle, Ban } from 'lucide-react';
import TripDetailsModal from '../../components/TripDetailsModal/TripDetailsModal';
import CreateTripModal from '../../components/CreateTripModal/CreateTripModal';
import SafetyScoreBadge from '../../components/SafetyScoreBadge/SafetyScoreBadge';
import { adminApi } from '../../services/adminApi';
import './TripsPage.css';

export default function TripsPage({ autoRefresh, initialStatusFilter }) {
  const [trips, setTrips] = useState([]);
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || 'ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadTrips = async () => {
    setLoading(true);
    const res = await adminApi.fetchTrips(statusFilter, searchQuery);
    setTrips(res);
    setLoading(false);
  };

  useEffect(() => {
    loadTrips();

    let timer;
    if (autoRefresh) {
      timer = setInterval(() => {
        adminApi.fetchTrips(statusFilter, searchQuery).then(setTrips);
      }, 5000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [statusFilter, searchQuery, autoRefresh]);

  const handleTripCreated = (newTrip) => {
    if (newTrip && newTrip.trip_status) {
      setStatusFilter(newTrip.trip_status);
    }
    loadTrips();
  };

  const handleEndTrip = async (e, tripId) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to mark this trip as COMPLETED?')) return;
    setErrorMsg('');
    const res = await adminApi.updateTripStatus(tripId, 'COMPLETED');
    if (res && !res.error) {
      loadTrips();
    } else {
      setErrorMsg(res?.error || 'Failed to end trip. Please try again.');
    }
  };

  const handleCancelTrip = async (e, tripId) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to CANCEL this trip?')) return;
    setErrorMsg('');
    const res = await adminApi.updateTripStatus(tripId, 'CANCELLED');
    if (res && !res.error) {
      loadTrips();
    } else {
      setErrorMsg(res?.error || 'Failed to cancel trip. Please try again.');
    }
  };

  const formatDate = (isoStr) => {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const getBadgeClass = (status) => {
    switch (status) {
      case 'ACTIVE': return 'badge-safe';
      case 'COMPLETED': return 'badge-secondary';
      case 'CANCELLED': return 'badge-danger';
      default: return 'badge-warning';
    }
  };

  return (
    <div className="trips-container">
      {errorMsg && (
        <div
          className="form-error-alert"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}
        >
          <span>{errorMsg}</span>
          <button
            onClick={() => setErrorMsg('')}
            style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontWeight: '700', fontSize: '0.9rem' }}
          >
            ✕
          </button>
        </div>
      )}
      <div className="trips-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 className="trips-title">Trip Records Database</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Manage active, completed, and pending bus trips
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div className="search-input-wrapper">
            <Search size={16} />
            <input
              type="text"
              className="search-input"
              placeholder="Search vehicle or route..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="filter-btn-group">
            {['ALL', 'ACTIVE', 'COMPLETED', 'PENDING', 'CANCELLED'].map((st) => (
              <button
                key={st}
                className={`filter-btn ${statusFilter === st ? 'active' : ''}`}
                onClick={() => setStatusFilter(st)}
              >
                {st}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowCreateModal(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 16px',
              borderRadius: 'var(--radius-md)',
              background: '#059669',
              color: '#ffffff',
              border: 'none',
              fontWeight: '600',
              fontSize: '0.85rem',
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(5, 150, 105, 0.3)',
              transition: 'all 0.2s ease',
              whiteSpace: 'nowrap'
            }}
          >
            <PlusCircle size={17} />
            Create New Trip
          </button>
        </div>
      </div>

      <div className="table-card">
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Loading trip records...
          </div>
        ) : trips.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            No trips matching the selected criteria.
          </div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Vehicle ID</th>
                <th>Route Name</th>
                <th>Driver</th>
                <th>Status</th>
                <th>Start Time</th>
                <th>End Time</th>
                <th>Alerts Count</th>
                <th>Safety Score</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {trips.map((t) => {
                const session = t.driving_sessions && t.driving_sessions.length > 0 ? t.driving_sessions[0] : null;
                const score = session?.safety_score ?? 100;
                const alerts = session?.total_alerts ?? 0;

                // A trip has safety score metrics only if it started driving or logged alert session data
                const hasStarted = t.trip_status === 'ACTIVE' ||
                                   t.trip_status === 'COMPLETED' ||
                                   (t.trip_status === 'CANCELLED' && (alerts > 0 || (session && session.started_at)));

                return (
                  <tr key={t.id}>
                    <td>
                      <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Bus size={14} color="#3b82f6" />
                        {t.vehicle_id}
                      </strong>
                    </td>
                    <td>{t.route_name}</td>
                    <td>
                      {t.drivers?.full_name ? (
                        t.drivers.full_name
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontStyle: 'italic', fontSize: '0.8rem' }}>Unassigned</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${getBadgeClass(t.trip_status)}`}>
                        {t.trip_status}
                      </span>
                    </td>
                    <td>{formatDate(t.trip_start_time)}</td>
                    <td>{formatDate(t.trip_end_time)}</td>
                    <td>{alerts}</td>
                    <td>
                      {!hasStarted ? (
                        <span style={{ color: 'var(--brand-gray)', fontSize: '0.8rem', fontWeight: '500' }}>N/A</span>
                      ) : (
                        <SafetyScoreBadge
                          score={score}
                          totalAlerts={alerts}
                          enableTooltip={false}
                        />
                      )}
                    </td>
                    <td>
                      <div className="action-btn-group">
                        <button className="action-btn" onClick={() => setSelectedTrip(t)} title="View Trip Details">
                          <Eye size={13} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                          Details
                        </button>
                        {t.trip_status === 'ACTIVE' && (
                          <button
                            className="action-btn"
                            onClick={(e) => handleEndTrip(e, t.id)}
                            style={{ color: '#10b981', borderColor: 'rgba(16, 185, 129, 0.3)', background: 'rgba(16, 185, 129, 0.08)' }}
                            title="End Trip (Mark Completed)"
                          >
                            <CheckCircle size={13} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                            End
                          </button>
                        )}
                        {(t.trip_status === 'ACTIVE' || t.trip_status === 'PENDING') && (
                          <button
                            className="action-btn"
                            onClick={(e) => handleCancelTrip(e, t.id)}
                            style={{ color: '#ef4444', borderColor: 'rgba(239, 68, 68, 0.3)', background: 'rgba(239, 68, 68, 0.08)' }}
                            title="Cancel Trip"
                          >
                            <Ban size={13} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {selectedTrip && (
        <TripDetailsModal trip={selectedTrip} onClose={() => setSelectedTrip(null)} />
      )}

      {showCreateModal && (
        <CreateTripModal
          onClose={() => setShowCreateModal(false)}
          onTripCreated={handleTripCreated}
        />
      )}
    </div>
  );
}