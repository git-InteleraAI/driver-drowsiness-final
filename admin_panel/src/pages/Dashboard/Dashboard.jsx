import React, { useState, useEffect } from 'react';
import { Bus, CheckCircle2, XCircle, Clock, AlertTriangle, AlertOctagon } from 'lucide-react';
import StatCard from '../../components/StatCard/StatCard';
import TripDetailsModal from '../../components/TripDetailsModal/TripDetailsModal';
import SafetyScoreBadge from '../../components/SafetyScoreBadge/SafetyScoreBadge';
import { adminApi } from '../../services/adminApi';
import './Dashboard.css';

export default function Dashboard({ autoRefresh }) {
  const [stats, setStats] = useState({
    totalTrips: 0,
    activeTrips: 0,
    completedTrips: 0,
    cancelledTrips: 0,
    pendingTrips: 0
  });

  const [activeTripsList, setActiveTripsList] = useState([]);
  const [recentEvents, setRecentEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTrip, setSelectedTrip] = useState(null);

  const loadDashboardData = async () => {
    try {
      const overview = await adminApi.fetchOverviewStats();
      setStats(overview);

      const trips = await adminApi.fetchTrips('ACTIVE');
      setActiveTripsList(trips);

      const res = await adminApi.fetchAlerts('ALL');
      const alertList = res.alerts || (Array.isArray(res) ? res : []);
      setRecentEvents(alertList.slice(0, 5));
    } catch (err) {
      console.error('Error loading dashboard:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData();

    let timer;
    if (autoRefresh) {
      timer = setInterval(() => {
        loadDashboardData();
      }, 5000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [autoRefresh]);

  const formatDate = (isoStr) => {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  return (
    <div className="dashboard-container">
      <div className="dashboard-title-row">
        <div>
          <h2 className="dashboard-title">Executive Fleet Operations</h2>
          <p className="dashboard-subtitle">
            Real-time Drivko AI monitoring, trip status tracking, and active manifests
          </p>
        </div>
      </div>

      {/* Top Metric Cards - Clean Trip Status Breakdown */}
      <div className="stats-grid">
        <StatCard
          title="Active Trips"
          value={stats.activeTrips}
          subtitle="Currently on route"
          icon={Bus}
          color="#0b7e52"
          bgLight="rgba(11, 126, 82, 0.12)"
        />
        <StatCard
          title="Completed Trips"
          value={stats.completedTrips}
          subtitle="Successfully arrived"
          icon={CheckCircle2}
          color="#539077"
          bgLight="rgba(83, 144, 119, 0.12)"
        />
        <StatCard
          title="Cancelled Trips"
          value={stats.cancelledTrips}
          subtitle="Trip status cancelled"
          icon={XCircle}
          color="#dc2626"
          bgLight="rgba(220, 38, 38, 0.12)"
        />
        <StatCard
          title="Total Trips"
          value={stats.totalTrips}
          subtitle={`${stats.pendingTrips} pending scheduled`}
          icon={Clock}
          color="#061e37"
          bgLight="rgba(6, 30, 55, 0.08)"
        />
      </div>

      {/* Main Grid: Active Trips Cards + Recent Alert Stream */}
      <div className="dashboard-grid-2col">
        {/* Active Trips Card */}
        <div className="card-panel">
          <div className="panel-header">
            <div className="panel-title">
              <Bus size={20} color="#0b7e52" />
              Live Active Trips ({activeTripsList.length})
            </div>
            <span className="badge badge-safe">
              <span className="pulse-dot"></span> Active Now
            </span>
          </div>

          {activeTripsList.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--brand-gray)' }}>
              No active trips in progress currently.
            </div>
          ) : (
            <div className="trips-grid">
              {activeTripsList.map((trip) => {
                const session = trip.driving_sessions && trip.driving_sessions.length > 0 ? trip.driving_sessions[0] : null;
                const score = session?.safety_score ?? 100;
                const alerts = session?.total_alerts ?? 0;
                return (
                  <div
                    key={trip.id}
                    className="trip-card-item"
                    onClick={() => setSelectedTrip(trip)}
                  >
                    <div className="trip-card-header">
                      <div className="trip-card-route">{trip.route_name}</div>
                      <span className="badge badge-safe">ACTIVE</span>
                    </div>

                    <div className="trip-card-vehicle">
                      <Bus size={14} />
                      Vehicle ID: <strong>{trip.vehicle_id}</strong>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}>
                      <span style={{ color: 'var(--brand-gray)' }}>Trip Safety Score:</span>
                      <SafetyScoreBadge
                        score={score}
                        totalAlerts={alerts}
                        enableTooltip={false}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Alerts Feed */}
        <div className="card-panel">
          <div className="panel-header">
            <div className="panel-title">
              <AlertTriangle size={20} color="#d97706" />
              Recent Fatigue Alerts
            </div>
          </div>

          {recentEvents.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--brand-gray)' }}>
              No recent fatigue alerts recorded.
            </div>
          ) : (
            <div className="events-list">
              {recentEvents.map((ev) => (
                <div key={ev.id} className="event-row-item">
                  <div className="event-content">
                    <div className="event-reason">{ev.reason}</div>
                    <div className="event-meta">
                      Vehicle: {ev.driving_sessions?.vehicle_id || 'N/A'} • {formatDate(ev.timestamp)}
                    </div>
                  </div>
                  <span className={`badge ${ev.status === 'HIGH RISK' ? 'badge-danger' : 'badge-warning'}`}>
                    {ev.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedTrip && (
        <TripDetailsModal trip={selectedTrip} onClose={() => setSelectedTrip(null)} />
      )}
    </div>
  );
}
