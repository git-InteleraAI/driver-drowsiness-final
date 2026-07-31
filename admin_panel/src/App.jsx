import React, { useState } from 'react';
import Header from './components/Header/Header';
import Sidebar from './components/Sidebar/Sidebar';
import Dashboard from './pages/Dashboard/Dashboard';
import TripsPage from './pages/Trips/TripsPage';
import TelemetryPage from './pages/Telemetry/TelemetryPage';
import ManifestPage from './pages/Manifest/ManifestPage';
import './App.css';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(false);

  const handleManualRefresh = () => {
    setLoading(true);
    setRefreshKey((prev) => prev + 1);
    setTimeout(() => setLoading(false), 500);
  };

  const renderActivePage = () => {
    switch (activeTab) {
      case 'dashboard':
        return <Dashboard key={refreshKey} autoRefresh={autoRefresh} />;
      case 'trips':
        return <TripsPage key={refreshKey} autoRefresh={autoRefresh} />;
      case 'telemetry':
        return <TelemetryPage key={refreshKey} autoRefresh={autoRefresh} />;
      case 'manifest':
        return <ManifestPage key={refreshKey} />;
      default:
        return <Dashboard key={refreshKey} autoRefresh={autoRefresh} />;
    }
  };

  return (
    <div className="app-layout">
      <Header
        onRefresh={handleManualRefresh}
        autoRefresh={autoRefresh}
        setAutoRefresh={setAutoRefresh}
        loading={loading}
      />
      <div className="app-body">
        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />
        <main className="app-main-content">
          {renderActivePage()}
        </main>
      </div>
    </div>
  );
}
