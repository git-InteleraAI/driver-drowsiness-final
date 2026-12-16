import React, { useState, useEffect } from 'react';
import { X, PlusCircle, Bus, MapPin, Calendar, Clock, Contact } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import './CreateTripModal.css';

export default function CreateTripModal({ onClose, onTripCreated }) {
  const [vehicleId, setVehicleId] = useState('');
  const [routeName, setRouteName] = useState('');
  const [status, setStatus] = useState('PENDING');
  const [startTime, setStartTime] = useState(new Date().toISOString().slice(0, 16));
  const [driverId, setDriverId] = useState('');
  const [drivers, setDrivers] = useState([]);
  const [loadingDrivers, setLoadingDrivers] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    adminApi.fetchDrivers().then((data) => {
      setDrivers(data || []);
      setLoadingDrivers(false);
    });
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!vehicleId.trim() || !routeName.trim()) {
      setErrorMsg('Please enter both Vehicle ID and Route Name.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');

    const formattedStartTime = new Date(startTime).toISOString();

    const payload = {
      vehicle_id: vehicleId.trim().toUpperCase(),
      route_name: routeName.trim(),
      trip_status: status,
      trip_start_time: formattedStartTime,
      driver_id: driverId || null
    };

    const created = await adminApi.createTrip(payload);
    setSubmitting(false);

    if (created && !created.error) {
      if (onTripCreated) onTripCreated(created);
      onClose();
    } else {
      setErrorMsg(created?.error || 'Failed to create trip record. Please try again.');
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container create-trip-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <PlusCircle size={20} color="#059669" />
              Create New Trip Record
            </div>
            <div className="modal-subtitle">Register a new scheduled (pending) or active bus trip</div>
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
              <Bus size={14} color="#059669" /> Vehicle ID
            </label>
            <input
              type="text"
              className="form-input"
              placeholder="e.g. BUS-303"
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">
              <MapPin size={14} color="#059669" /> Route Name
            </label>
            <input
              type="text"
              className="form-input"
              placeholder="e.g. Hyderabad - Bangalore Express"
              value={routeName}
              onChange={(e) => setRouteName(e.target.value)}
              required
            />
          </div>

          <div className="form-row-2col">
            <div className="form-group">
              <label className="form-label">
                <Clock size={14} color="#059669" /> Initial Status
              </label>
              <select
                className="form-select"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="PENDING">PENDING (Scheduled)</option>
                <option value="ACTIVE">ACTIVE (In Transit)</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">
                <Calendar size={14} color="#059669" /> Scheduled Start Time
              </label>
              <input
                type="datetime-local"
                className="form-input"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">
              <Contact size={14} color="#059669" /> Assign Driver (Optional)
            </label>
            {loadingDrivers ? (
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Loading drivers...</div>
            ) : drivers.length === 0 ? (
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                No registered drivers found. The trip can still be created and assigned later.
              </div>
            ) : (
              <select
                className="form-select"
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id} disabled={!!d.active_trip}>
                    {d.full_name} ({d.email}){d.active_trip ? ` — Busy on ${d.active_trip.vehicle_id}` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn-primary-green" disabled={submitting}>
              {submitting ? 'Creating Trip...' : 'Create Trip Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}