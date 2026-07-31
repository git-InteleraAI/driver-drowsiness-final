import React, { useState } from 'react';
import { AlertOctagon, Info } from 'lucide-react';
import './MetricsBadges.css';

export default function RiskScoreBadge({ riskScore = 0, status = 'NORMAL' }) {
  const [showTooltip, setShowTooltip] = useState(false);

  const score = typeof riskScore === 'number' ? riskScore : parseFloat(riskScore || 0);

  const getRiskStyle = (s) => {
    if (s >= 80) return { label: 'High Danger', color: '#ef4444' };
    if (s >= 50) return { label: 'Warning Risk', color: '#f59e0b' };
    return { label: 'Normal / Safe', color: '#10b981' };
  };

  const style = getRiskStyle(score);

  return (
    <div
      className="metric-badge-container"
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
    >
      <div className="metric-badge-pill" style={{ color: style.color }}>
        <AlertOctagon size={14} color={style.color} />
        <span>{score.toFixed(1)}% Risk</span>
        <Info size={13} className="info-icon" />
      </div>

      {showTooltip && (
        <div className="metric-tooltip-popup align-right" onClick={(e) => e.stopPropagation()}>
          <div className="tooltip-header">
            <AlertOctagon size={16} color={style.color} />
            <span>Risk Score Explanation</span>
          </div>

          <div className="tooltip-body">
            <div className="tooltip-row">
              <span className="tooltip-label">Peak Risk Level:</span>
              <span className="tooltip-value" style={{ color: style.color, fontWeight: 700 }}>
                {score.toFixed(1)}% ({style.label})
              </span>
            </div>

            <div className="tooltip-divider" />

            <div className="tooltip-row">
              <span className="tooltip-label">Scale Reference:</span>
              <span className="tooltip-value">0% to 100%</span>
            </div>

            <div className="tooltip-row">
              <span className="tooltip-label">100% HIGH RISK:</span>
              <span className="tooltip-value" style={{ color: '#ef4444' }}>Micro-sleep / Posture Fall</span>
            </div>

            <div className="tooltip-row">
              <span className="tooltip-label">50% WARNING:</span>
              <span className="tooltip-value" style={{ color: '#f59e0b' }}>Elevated PERCLOS / Yawning</span>
            </div>

            <div className="tooltip-divider" />

            <div className="tooltip-formula">
              <strong>Calculation Basis:</strong>
              <div className="formula-box">
                Real-time PERCLOS (Eye closure %) + Head/Torso Posture Collapse
              </div>
            </div>

            <div className="tooltip-note">
              🚨 Represents the highest instantaneous danger state detected during driver camera monitoring.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
