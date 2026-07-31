import React, { useState, useEffect } from 'react';
import { RefreshCw, Activity, Clock } from 'lucide-react';
import drivkoLogo from '../../../images/drivko_logo-nobg.png';
import './Header.css';

export default function Header({ onRefresh, autoRefresh, setAutoRefresh, loading }) {
  const [timeStr, setTimeStr] = useState('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeStr(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="header-container">
      <div className="header-left">
        <img src={drivkoLogo} alt="Drivko AI Logo" className="header-logo" />
        <div className="header-title-group">
          <h1 className="header-title">Drivko Safety Operations</h1>
          <span className="header-subtitle">Driver Drowsiness AI Admin Portal</span>
        </div>
      </div>

      <div className="header-right">
        <div className="time-display">
          <Clock size={14} style={{ display: 'inline', marginRight: '6px' }} />
          {timeStr}
        </div>

        <button
          className={`poll-toggle ${autoRefresh ? 'active' : ''}`}
          onClick={() => setAutoRefresh(!autoRefresh)}
          title="Toggle 5-second automatic data polling"
        >
          <Activity size={14} />
          Auto 5s Refresh: {autoRefresh ? 'ON' : 'OFF'}
        </button>

        <button
          className={`refresh-btn ${loading ? 'spinning' : ''}`}
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={14} />
          {loading ? 'Updating...' : 'Refresh'}
        </button>
      </div>
    </header>
  );
}
