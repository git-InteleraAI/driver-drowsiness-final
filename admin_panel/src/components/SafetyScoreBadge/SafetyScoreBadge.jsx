import React, { useState } from 'react';
import { ShieldCheck, ShieldAlert, Info } from 'lucide-react';
import './SafetyScoreBadge.css';

export default function SafetyScoreBadge({
  score,
  warningCount = 0,
  highRiskCount = 0,
  totalAlerts = 0,
  align = 'left',
  enableTooltip = true
}) {
  const [showTooltip, setShowTooltip] = useState(false);

  const warningPts = warningCount * 2;
  const highRiskPts = highRiskCount * 10;
  const rawDeductions = warningPts + highRiskPts;

  // Dynamically calculate score from events if alerts exist, otherwise fallback to score prop
  const hasAlertEvents = warningCount > 0 || highRiskCount > 0;
  const computedScore = hasAlertEvents
    ? Math.max(0, 100 - rawDeductions)
    : (score ?? 100);

  const getGrade = (s) => {
    if (s >= 90) return { label: 'Excellent', color: '#10b981' };
    if (s >= 75) return { label: 'Good', color: '#3b82f6' };
    if (s >= 60) return { label: 'Needs Attention', color: '#f59e0b' };
    return { label: 'High Risk', color: '#ef4444' };
  };

  const grade = getGrade(computedScore);

  return (
    <div
      className="safety-score-container"
      onMouseEnter={() => enableTooltip && setShowTooltip(true)}
      onMouseLeave={() => enableTooltip && setShowTooltip(false)}
    >
      <div className="safety-score-pill" style={{ color: grade.color }}>
        {computedScore >= 80 ? (
          <ShieldCheck size={15} color={grade.color} />
        ) : (
          <ShieldAlert size={15} color={grade.color} />
        )}
        <span>{computedScore} / 100</span>
        {enableTooltip && <Info size={13} className="info-icon" />}
      </div>

      {enableTooltip && showTooltip && (
        <div className={`score-tooltip-popup ${align === 'right' ? 'align-right' : ''}`} onClick={(e) => e.stopPropagation()}>
          <div className="tooltip-header">
            <ShieldCheck size={16} color={grade.color} />
            <span>Safety Score Justification</span>
          </div>

          <div className="tooltip-body">
            <div className="tooltip-row">
              <span className="tooltip-label">Current Grade:</span>
              <span className="tooltip-value" style={{ color: grade.color, fontWeight: 700 }}>
                {grade.label} ({computedScore}/100)
              </span>
            </div>

            <div className="tooltip-divider" />

            <div className="tooltip-row">
              <span className="tooltip-label">Base Driver Score:</span>
              <span className="tooltip-value">100 pts</span>
            </div>

            <div className="tooltip-row">
              <span className="tooltip-label">Warning Deductions:</span>
              <span className="tooltip-value" style={{ color: warningCount > 0 ? '#f59e0b' : 'inherit' }}>
                -{warningPts.toLocaleString()} pts ({warningCount.toLocaleString()} warning{warningCount !== 1 ? 's' : ''} × 2 pts)
              </span>
            </div>

            <div className="tooltip-row">
              <span className="tooltip-label">High Risk Deductions:</span>
              <span className="tooltip-value" style={{ color: highRiskCount > 0 ? '#ef4444' : 'inherit' }}>
                -{highRiskPts.toLocaleString()} pts ({highRiskCount.toLocaleString()} high risk{highRiskCount !== 1 ? 's' : ''} × 10 pts)
              </span>
            </div>

            <div className="tooltip-divider" />

            <div className="tooltip-formula">
              <strong>Calculation Formula:</strong>
              <div className="formula-box">
                Score = Max(0, 100 - Warnings×2 - HighRisks×10)
              </div>
            </div>

            {!hasAlertEvents ? (
              <div className="tooltip-note">
                ✨ Perfect safety record! Zero fatigue, eye closure, or posture collapse alerts detected.
              </div>
            ) : (
              <div className="tooltip-note" style={{ background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', color: '#ef4444' }}>
                ⚠️ Score reduced due to {warningCount.toLocaleString()} warning(s) and {highRiskCount.toLocaleString()} high-risk fatigue/posture alert(s).
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
