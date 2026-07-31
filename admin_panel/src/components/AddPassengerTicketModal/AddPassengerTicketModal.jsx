import React, { useState, useEffect } from 'react';
import { X, UserPlus, Bus, Ticket, Key, Hash } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import '../CreateTripModal/CreateTripModal.css';

export default function AddPassengerTicketModal({ onClose, onTicketCreated }) {
  const [passengerName, setPassengerName] = useState('');
  const [tripId, setTripId] = useState('');
  const [pnrNumber, setPnrNumber] = useState('');
  const [ticketNumber, setTicketNumber] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [trips, setTrips] = useState([]);
  const [loadingTrips, setLoadingTrips] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    adminApi.fetchTrips('ALL').then((data) => {
      setTrips(data || []);
      if (data && data.length > 0) {
        setTripId(data[0].id);
      }
      setLoadingTrips(false);
    });
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!passengerName.trim() || !tripId) {
      setErrorMsg('Please enter Passenger Name and select a Trip.');
      return;
    }

    if (!pnrNumber.trim() && !ticketNumber.trim() && !serialNumber.trim()) {
      setErrorMsg('Please provide at least one reference number (PNR, Ticket Number, or Serial Number).');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');

    const payload = {
      trip_id: tripId,
      passenger_name: passengerName.trim(),
      pnr_number: pnrNumber.trim() || null,
      ticket_number: ticketNumber.trim() || null,
      serial_number: serialNumber.trim() || null
    };

    const created = await adminApi.createPassengerTicket(payload);
    setSubmitting(false);

    if (created) {
      if (onTicketCreated) onTicketCreated(created);
      onClose();
    } else {
      setErrorMsg('Failed to create ticket record. Please try again.');
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container create-trip-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <UserPlus size={20} color="#059669" />
              Add Passenger Ticket Record
            </div>
            <div className="modal-subtitle">Issue or register a new passenger ticket for a trip</div>
          </div>
          <button className="modal-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          {errorMsg && (
            <div className="form-error-alert">
              {errorMsg}
            </div>
          )}

          <div className="form-group">
            <label className="form-label">
              <UserPlus size={14} color="#059669" /> Passenger Full Name
            </label>
            <input
              type="text"
              className="form-input"
              placeholder="e.g. John Doe / Vijay Durga"
              value={passengerName}
              onChange={(e) => setPassengerName(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">
              <Bus size={14} color="#059669" /> Assigned Trip / Route
            </label>
            {loadingTrips ? (
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Loading trips...</div>
            ) : trips.length === 0 ? (
              <div style={{ fontSize: '0.85rem', color: '#ef4444' }}>No trips available. Please create a trip first.</div>
            ) : (
              <select
                className="form-select"
                value={tripId}
                onChange={(e) => setTripId(e.target.value)}
                required
              >
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.vehicle_id} - {t.route_name} ({t.trip_status})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="form-row-2col">
            <div className="form-group">
              <label className="form-label">
                <Ticket size={14} color="#059669" /> PNR Number
              </label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. PNR1002030"
                value={pnrNumber}
                onChange={(e) => setPnrNumber(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">
                <Key size={14} color="#059669" /> Ticket Number
              </label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. TKT998877"
                value={ticketNumber}
                onChange={(e) => setTicketNumber(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">
              <Hash size={14} color="#059669" /> Serial Number (Optional)
            </label>
            <input
              type="text"
              className="form-input"
              placeholder="e.g. SRL112233"
              value={serialNumber}
              onChange={(e) => setSerialNumber(e.target.value)}
            />
          </div>

          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn-primary-green" disabled={submitting || trips.length === 0}>
              {submitting ? 'Adding Ticket...' : 'Add Passenger Ticket'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
