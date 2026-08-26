import React, { useState, useEffect } from 'react';
import { Activity, MapPin, AlertOctagon, AlertTriangle, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import StatCard from '../../components/StatCard/StatCard';
import { adminApi } from '../../services/adminApi';
import { getLocationName } from '../../utils/geocoding';
import './TelemetryPage.css';

function LocationPopoverCell({ lat, lon }) {
  const [isOpen, setIsOpen] = useState(false);
  const [placeName, setPlaceName] = useState(null);
  const [loading, setLoading] = useState(false);

  if (lat == null || lon == null) {
    return <span style={{ color: 'var(--brand-gray)', fontSize: '0.8rem' }}>N/A</span>;
  }

  const handleToggle = (e) => {
    e.stopPropagation();
    if (!isOpen && !placeName) {
      setLoading(true);
      getLocationName(lat, lon).then((res) => {
        setPlaceName(res);
        setLoading(false);
      });
    }
    setIsOpen(!isOpen);
  };

  const mapUrl = `https://www.google.com/maps?q=${lat},${lon}`;

  return (
    <div className="location-popover-wrapper">
      <button
        className="gps-btn"
        onClick={handleToggle}
        title="Click to view full location place name"
      >
        <MapPin size={13} style={{ color: 'var(--brand-emerald)', flexShrink: 0 }} />
        <span>{Number(lat).toFixed(4)}, {Number(lon).toFixed(4)}</span>
      </button>

      {isOpen && (
        <div className="gps-popover-box" onClick={(e) => e.stopPropagation()}>
          <div className="gps-popover-header">
            <span>📍 Location Details</span>
            <button className="gps-popover-close" onClick={() => setIsOpen(false)}>×</button>
          </div>
          <div className="gps-popover-body">
            {loading ? (
              <span className="gps-loading-text">Resolving place address...</span>
            ) : (
              <p className="gps-address-text">{placeName}</p>
            )}
          </div>
          <div className="gps-popover-footer">
            <span className="gps-coords-tag">{Number(lat).toFixed(4)}, {Number(lon).toFixed(4)}</span>
            <a
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="gps-map-link"
            >
              Google Maps ↗
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TelemetryPage({ autoRefresh }) {
  const [telemetryData, setTelemetryData] = useState({
    totalCount: 0,
    highRiskCount: 0,
    warningCount: 0,
    events: []
  });
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const loadTelemetry = async () => {
    setLoading(true);
    const offset = (currentPage - 1) * pageSize;
    let data;

    // Use specific endpoint depending on whether we are filtering/searching
    if (severityFilter === 'ALL' && !searchQuery.trim()) {
      data = await adminApi.fetchTelemetryEvents(pageSize, offset);
    } else {
      data = await adminApi.fetchAlerts(severityFilter, searchQuery.trim(), pageSize, offset);
      // Normalize alerts payload to events
      data.events = data.alerts || []; 
    }
    
    setTelemetryData({
      totalCount: data.total_count || data.totalCount || 0,
      highRiskCount: data.high_risk_count || data.highRiskCount || 0,
      warningCount: data.warning_count || data.warningCount || 0,
      events: data.events || []
    });
    setLoading(false);
  };

  // Trigger data load with a debounce for smooth typing
  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      loadTelemetry();
    }, 400);

    return () => clearTimeout(delayDebounceFn);
  }, [currentPage, pageSize, severityFilter, searchQuery]);

  // Handle auto-refresh interval
  useEffect(() => {
    let timer;
    if (autoRefresh) {
      timer = setInterval(() => {
        loadTelemetry();
      }, 5000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [autoRefresh, currentPage, pageSize, severityFilter, searchQuery]);

  const formatDate = (isoStr) => {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  const { totalCount, highRiskCount, warningCount, events } = telemetryData;

  // Pagination calculations based on server counts
  let activeCount = totalCount;
  if (severityFilter === 'HIGH_RISK') activeCount = highRiskCount;
  if (severityFilter === 'WARNING') activeCount = warningCount;
  
  const totalPages = Math.max(1, Math.ceil(activeCount / pageSize));
  const startIndex = (currentPage - 1) * pageSize;

  return (
    <div className="telemetry-container">
      <div className="telemetry-header">
        <div>
          <h2 className="telemetry-title">Telemetry & Fatigue Alerts</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--brand-gray)' }}>
            Real-time Eye Aspect Ratio (EAR), Mouth Aspect Ratio (MAR), PERCLOS, Posture, GPS Location & Fatigue Events
          </p>
        </div>

        <div className="trips-filter-bar">
          <div className="search-input-wrapper">
            <Search size={16} />
            <input
              type="text"
              className="search-input"
              placeholder="Search trigger reason, vehicle..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1); // Reset to page 1 on new search
              }}
            />
          </div>

          <div className="filter-btn-group">
            <button
              className={`filter-btn ${severityFilter === 'ALL' ? 'active' : ''}`}
              onClick={() => {
                setSeverityFilter('ALL');
                setCurrentPage(1);
              }}
            >
              All Events ({totalCount})
            </button>
            <button
              className={`filter-btn ${severityFilter === 'HIGH_RISK' ? 'active' : ''}`}
              onClick={() => {
                setSeverityFilter('HIGH_RISK');
                setCurrentPage(1);
              }}
            >
              High Risk ({highRiskCount})
            </button>
            <button
              className={`filter-btn ${severityFilter === 'WARNING' ? 'active' : ''}`}
              onClick={() => {
                setSeverityFilter('WARNING');
                setCurrentPage(1);
              }}
            >
              Warnings ({warningCount})
            </button>
          </div>
        </div>
      </div>

      {/* Top Persistent KPI Cards */}
      <div className="telemetry-stats-grid">
        <StatCard
          title="Total Telemetry Events"
          value={totalCount}
          subtitle="Exact database record count"
          icon={Activity}
          color="#539077"
          bgLight="rgba(83, 144, 119, 0.12)"
        />
        <StatCard
          title="Critical Sleep Events"
          value={highRiskCount}
          subtitle="Micro-sleep / Severe"
          icon={AlertOctagon}
          color="#dc2626"
          bgLight="rgba(220, 38, 38, 0.12)"
        />
        <StatCard
          title="Early Fatigue Warnings"
          value={warningCount}
          subtitle="Yawning / Slumping"
          icon={AlertTriangle}
          color="#d97706"
          bgLight="rgba(217, 119, 6, 0.12)"
        />
      </div>

      {/* Data Table */}
      <div className="table-card">
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--brand-gray)' }}>
            Loading telemetry & alert events...
          </div>
        ) : events.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--brand-gray)' }}>
            No warning or risk events matching criteria.
          </div>
        ) : (
          <>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Trigger Reason</th>
                  <th>Vehicle / Route</th>
                  <th>EAR (Eye Ratio)</th>
                  <th>MAR (Mouth Ratio)</th>
                  <th>PERCLOS</th>
                  <th>Posture State</th>
                  <th>Risk Score</th>
                  <th>GPS Coordinates</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => {
                  const earVal = ev.ear ?? 0;
                  const marVal = ev.mar ?? 0;
                  const perclosVal = ev.perclos ?? 0;
                  const riskVal = ev.risk_score ?? 0;

                  const earColor = earVal < 0.2 ? '#dc2626' : earVal < 0.25 ? '#d97706' : '#0b7e52';
                  const marColor = marVal > 0.6 ? '#d97706' : '#0b7e52';
                  const perclosColor = perclosVal > 25 ? '#dc2626' : perclosVal > 15 ? '#d97706' : '#0b7e52';
                  const riskColor = riskVal > 60 ? '#dc2626' : riskVal > 30 ? '#d97706' : '#0b7e52';

                  return (
                    <tr key={ev.id}>
                      <td>
                        <span className={`badge ${ev.status === 'HIGH RISK' ? 'badge-danger' : 'badge-warning'}`}>
                          {ev.status === 'HIGH RISK' ? <AlertOctagon size={12} /> : <AlertTriangle size={12} />}
                          {ev.status}
                        </span>
                      </td>
                      <td>
                        <strong style={{ color: 'var(--brand-dark-blue)' }}>{ev.reason}</strong>
                      </td>
                      <td>
                        <strong>{ev.driving_sessions?.vehicle_id || 'N/A'}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--brand-gray)' }}>
                          {ev.driving_sessions?.trips?.route_name || ev.session_id.substring(0, 8)}
                        </div>
                      </td>
                      <td>
                        <div className="gauge-bar-container">
                          <div
                            className="gauge-bar-fill"
                            style={{ width: `${Math.min(100, (earVal / 0.4) * 100)}%`, backgroundColor: earColor }}
                          ></div>
                        </div>
                        <span className="metric-pill" style={{ color: earColor }}>
                          {earVal}
                        </span>
                      </td>
                      <td>
                        <div className="gauge-bar-container">
                          <div
                            className="gauge-bar-fill"
                            style={{ width: `${Math.min(100, (marVal / 1.0) * 100)}%`, backgroundColor: marColor }}
                          ></div>
                        </div>
                        <span className="metric-pill" style={{ color: marColor }}>
                          {marVal}
                        </span>
                      </td>
                      <td>
                        <span className="metric-pill" style={{ color: perclosColor }}>
                          {perclosVal}%
                        </span>
                      </td>
                      <td>
                        <span className="badge badge-info">{ev.posture_state || 'NORMAL'}</span>
                      </td>
                      <td>
                        <strong style={{ color: riskColor }}>{riskVal} / 100</strong>
                      </td>
                      <td>
                        <LocationPopoverCell lat={ev.latitude} lon={ev.longitude} />
                      </td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--brand-gray)' }}>
                        {formatDate(ev.timestamp)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Pagination Controls Bar */}
            <div className="pagination-bar">
              <div>
                Showing <strong>{events.length > 0 ? startIndex + 1 : 0}</strong> to <strong>{Math.min(startIndex + pageSize, activeCount)}</strong> of <strong>{activeCount}</strong> matching events ({totalCount} total in DB)
              </div>
              <div className="pagination-controls">
                <button
                  className="page-btn"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(1)}
                >
                  First
                </button>
                <button
                  className="page-btn"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                >
                  <ChevronLeft size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Prev
                </button>

                <span style={{ fontWeight: 600, color: 'var(--brand-dark-blue)' }}>
                  Page {currentPage} of {totalPages}
                </span>

                <button
                  className="page-btn"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                >
                  Next <ChevronRight size={14} style={{ display: 'inline', verticalAlign: 'middle' }} />
                </button>
                <button
                  className="page-btn"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                >
                  Last
                </button>

                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  style={{
                    padding: '4px 8px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-card)',
                    fontSize: '0.8rem',
                    color: 'var(--brand-dark-blue)',
                    cursor: 'pointer'
                  }}
                >
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                  <option value={250}>250 / page</option>
                  <option value={500}>500 / page</option>
                </select>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}