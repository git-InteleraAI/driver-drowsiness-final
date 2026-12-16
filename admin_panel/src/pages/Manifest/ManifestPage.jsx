import React, { useState, useEffect } from 'react';
import { Users, Ticket, Key, CheckCircle, Bus, UserPlus } from 'lucide-react';
import AddPassengerTicketModal from '../../components/AddPassengerTicketModal/AddPassengerTicketModal';
import { adminApi } from '../../services/adminApi';
import './ManifestPage.css';

export default function ManifestPage() {
  const [activeSubTab, setActiveSubTab] = useState('tickets');
  const [manifests, setManifests] = useState([]);
  const [auditSessions, setAuditSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddTicketModal, setShowAddTicketModal] = useState(false);

  const loadLogs = async () => {
    setLoading(true);
    const res = await adminApi.fetchManifestAndAuditLogs();
    setManifests(res.manifests || []);
    setAuditSessions(res.auditSessions || []);
    setLoading(false);
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const formatDate = (isoStr) => {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="manifest-container">
      <div className="manifest-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h2 className="manifest-title">Passenger Tickets & Verification Logs</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Manage passenger ticket records and track passenger verification access logs
          </p>
        </div>

        <button
          onClick={() => setShowAddTicketModal(true)}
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
          <UserPlus size={17} />
          Add Passenger Ticket
        </button>
      </div>

      <div className="tabs-header">
        <button
          className={`tab-btn ${activeSubTab === 'tickets' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('tickets')}
        >
          <Ticket size={16} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
          Ticket Records ({manifests.length})
        </button>
        <button
          className={`tab-btn ${activeSubTab === 'audit' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('audit')}
        >
          <Key size={16} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
          Passenger Verification Logs ({auditSessions.length})
        </button>
      </div>

      <div className="table-card">
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Loading passenger records...
          </div>
        ) : activeSubTab === 'tickets' ? (
          manifests.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
              No passenger ticket entries found.
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Passenger Name</th>
                  <th>PNR Number</th>
                  <th>Ticket Number</th>
                  <th>Serial Number</th>
                  <th>Assigned Vehicle / Route</th>
                  <th>Trip Status</th>
                  <th>Created At</th>
                </tr>
              </thead>
              <tbody>
                {manifests.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <strong style={{ color: 'var(--text-primary)' }}>{m.passenger_name}</strong>
                    </td>
                    <td>{m.pnr_number || '-'}</td>
                    <td>{m.ticket_number || '-'}</td>
                    <td>{m.serial_number || '-'}</td>
                    <td>
                      <Bus size={13} color="#3b82f6" style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                      {m.trips?.vehicle_id || 'N/A'} ({m.trips?.route_name || '-'})
                    </td>
                    <td>
                      <span className="badge badge-info">{m.trips?.trip_status || 'UNKNOWN'}</span>
                    </td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {formatDate(m.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : (
          auditSessions.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
              No trip access audit sessions logged yet.
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Passenger Email</th>
                  <th>Reference Type</th>
                  <th>Reference Value</th>
                  <th>Vehicle / Route</th>
                  <th>Verified At</th>
                  <th>Last Seen At</th>
                </tr>
              </thead>
              <tbody>
                {auditSessions.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.passengers?.name || 'Passenger'}</strong>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {a.passengers?.email || '-'}
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-secondary">{a.reference_type}</span>
                    </td>
                    <td>
                      <strong>{a.reference_value}</strong>
                    </td>
                    <td>{a.trips?.vehicle_id} ({a.trips?.route_name})</td>
                    <td style={{ fontSize: '0.8rem' }}>{formatDate(a.verified_at)}</td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {formatDate(a.last_seen_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>

      {showAddTicketModal && (
        <AddPassengerTicketModal
          onClose={() => setShowAddTicketModal(false)}
          onTicketCreated={loadLogs}
        />
      )}
    </div>
  );
}
