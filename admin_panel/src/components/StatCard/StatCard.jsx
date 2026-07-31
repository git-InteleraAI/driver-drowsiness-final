import React from 'react';
import './StatCard.css';

export default function StatCard({ title, value, subtitle, icon: Icon, color = '#3b82f6', bgLight = 'rgba(59, 130, 246, 0.12)' }) {
  return (
    <div className="stat-card">
      <div className="stat-icon-wrapper" style={{ backgroundColor: bgLight, color: color }}>
        {Icon && <Icon size={26} />}
      </div>
      <div className="stat-info">
        <div className="stat-title">{title}</div>
        <div className="stat-value">{value}</div>
        {subtitle && <div className="stat-subtitle">{subtitle}</div>}
      </div>
    </div>
  );
}
