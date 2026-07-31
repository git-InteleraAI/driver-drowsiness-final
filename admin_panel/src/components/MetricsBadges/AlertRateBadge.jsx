import React, { useState } from 'react';
import { Zap, Info } from 'lucide-react';
import './MetricsBadges.css';

export default function AlertRateBadge({ alertRate = 0, totalAlerts = 0, durationHours = 0 }) {
  const [showTooltip, setShowTooltip] = useState(false);

  const rate = typeof alertRate === 'number' ? alertRate.toFixed(2) : parseFloat(alertRate || 0).toFixed(2);
  const isHigh = rate > 3.0;

  return (
    <div
      className="metric-badge-container"
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
    >
      <div className="metric-badge-pill" style={{ color: isHigh ? '#ef4444' : '#06b6d4' }}>
        <Zap size={14} color={isHigh ? '#ef4444' : '#06b6d4'} />
        <span>{rate} alerts/hr</span>
        <Info size={13} className="info-icon" />
      </div>

      {showTooltip && (
        <div className="metric-tooltip-popup" onClick={(e) => e.stopPropagation()}>
          <div className="tooltip-header">
            <Zap size={16} color={isHigh ? '#ef4444' : '#06b6d4'} />
            <span>Alert Rate Explanation</span>
          </div>

          <div className="tooltip-body">
            <div className="tooltip-row">
              <span className="tooltip-label">Current Rate:</span>
              <span className="tooltip-value" style={{ color: isHigh ? '#ef4444' : '#06b6d4', fontWeight: 700 }}>
                {rate} alerts / hour
              </span>
            </div>

            <div className="tooltip-divider" />

            <div className="tooltip-row">
              <span className="tooltip-label">Total Alerts Logged:</span>
              <span className="tooltip-value">{totalAlerts} alerts</span>
            </div>

            <div className="tooltip-row">
              <span className="tooltip-label">Driving Duration:</span>
              <span className="tooltip-value">{durationHours > 0 ? `${durationHours.toFixed(2)} hrs` : 'N/A'}</span>
            </div>

            <div className="tooltip-divider" />

            <div className="tooltip-formula">
              <strong>Calculation Formula:</strong>
              <div className="formula-box">
                Alert Rate = Total Alerts ÷ Trip Duration (Hours)
              </div>
            </div>

            <div className="tooltip-note" style={{ background: 'rgba(6, 182, 212, 0.08)', borderColor: 'rgba(6, 182, 212, 0.2)', color: '#0891b2' }}>
              💡 Normal target is &lt; 1.0 alert/hr. Higher rates indicate frequent micro-sleeps or posture fatigue events.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
