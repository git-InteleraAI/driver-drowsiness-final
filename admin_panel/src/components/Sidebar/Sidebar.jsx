import React from 'react';
import { LayoutDashboard, Bus, ShieldAlert, Users } from 'lucide-react';
import './Sidebar.css';

export default function Sidebar({ activeTab, setActiveTab }) {
  const navItems = [
    { id: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard },
    { id: 'trips', label: 'Trip Records', icon: Bus },
    { id: 'telemetry', label: 'Telemetry & Fatigue Alerts', icon: ShieldAlert },
    { id: 'manifest', label: 'Passenger Tickets', icon: Users },
  ];

  return (
    <aside className="sidebar-container">
      <nav className="sidebar-nav">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              className={`sidebar-item ${isActive ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <Icon size={18} className="sidebar-item-icon" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
