import React, { useState } from 'react';
import { getApiBaseUrl, setApiBaseUrl, getWsBaseUrl, setWsBaseUrl, isGitHubPages, isVercel } from '../services/api';
import {
  Settings,
  RefreshCw,
  Cpu,
  Activity,
  X,
  Keyboard,
  Maximize,
  Minimize,
  Gamepad2,
  Server,
  ShieldCheck,
  Database,
  Wifi,
  Truck,
  Box,
} from 'lucide-react';

export type AppTab = 'control' | 'twin' | 'monitoring' | 'admin';

interface HeaderProps {
  vehicleConnected: boolean;
  vehiculoId: number;
  setVehiculoId: (id: number) => void;
  keyboardEnabled: boolean;
  setKeyboardEnabled: (enabled: boolean) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  apiHealthy?: boolean | null;
  rdsHealthy?: boolean | null;
  wsStatus?: any;
  onReconnectWs?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  vehicleConnected,
  vehiculoId,
  setVehiculoId,
  keyboardEnabled,
  setKeyboardEnabled,
  isFullscreen = false,
  onToggleFullscreen,
  activeTab,
  setActiveTab,
  apiHealthy = true,
  rdsHealthy = true,
  wsStatus = 'disconnected',
}) => {
  const [showConfig, setShowConfig] = useState(false);
  const [tempApi, setTempApi] = useState(getApiBaseUrl());
  const [tempWs, setTempWs] = useState(getWsBaseUrl());

  const handleSaveConfig = () => {
    setApiBaseUrl(tempApi);
    setWsBaseUrl(tempWs);
    setShowConfig(false);
    window.location.reload();
  };

  const getApiStatusBadge = () => {
    if (apiHealthy === null) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-950/80 text-amber-400 border border-amber-500/30"
          title="Servidor AWS: Comprobando disponibilidad HTTP..."
        >
          <RefreshCw className="w-2.5 h-2.5 animate-spin" />
          AWS 21 APIs: <strong>Comprobando...</strong>
        </span>
      );
    }

    if (apiHealthy) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-950/80 text-emerald-400 border border-emerald-500/30"
          title="Servidor AWS: 21 servicios y endpoints REST disponibles"
        >
          <Server className="w-2.5 h-2.5" />
          AWS: <strong>Disponible</strong>
        </span>
      );
    }

    return (
      <span
        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-950/80 text-rose-400 border border-rose-500/30"
        title="Servidor AWS: No responde a la comprobación de salud"
      >
        <Server className="w-2.5 h-2.5" />
        AWS: <strong>No disponible</strong>
      </span>
    );
  };

  return (
    <>
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-30 px-3 py-1.5 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          {/* Logo & Título & Selector de Vista */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-gradient-to-br from-amber-500 to-amber-700 text-black shadow-md shadow-amber-500/20">
                <Cpu className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.2]" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="text-sm sm:text-lg font-bold tracking-tight text-white">
                    Excavadora IoT
                  </h1>
                  <span className="text-[9px] font-mono uppercase tracking-wider px-1 py-0.2 rounded bg-slate-800 text-amber-400 border border-slate-700">
                    RC
                  </span>
                </div>
              </div>
            </div>

            {/* BARRA DE NAVEGACIÓN LIMPIA: CONTROL / GEMELO DIGITAL / MONITOREO / ADMINISTRACIÓN */}
            <nav className="flex items-center bg-slate-950 p-0.5 rounded-xl border border-slate-800" aria-label="Navegación principal">
              <button
                type="button"
                onClick={() => setActiveTab('control')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'control'
                    ? 'bg-amber-500 text-black shadow-md font-bold'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
                aria-current={activeTab === 'control' ? 'page' : undefined}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>Control</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('twin')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'twin'
                    ? 'bg-amber-500 text-black shadow-md font-bold'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
                aria-current={activeTab === 'twin' ? 'page' : undefined}
              >
                <Box className="w-3.5 h-3.5" />
                <span>Gemelo Digital</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('monitoring')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'monitoring'
                    ? 'bg-amber-500 text-black shadow-md font-bold'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
                aria-current={activeTab === 'monitoring' ? 'page' : undefined}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Monitoreo</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-amber-500 text-black shadow-md font-bold'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
                aria-current={activeTab === 'admin' ? 'page' : undefined}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Administración</span>
              </button>
            </nav>

            {/* SELECTOR RÁPIDO DE VEHÍCULO / UNIDAD */}
            <div className="flex items-center gap-1.5 bg-slate-950 px-2.5 py-1 rounded-xl border border-slate-800 shadow-inner">
              <Truck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <select
                value={vehiculoId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setVehiculoId(id);
                  localStorage.setItem('IOT_VEHICULO_ID', String(id));
                }}
                className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                title="Selecciona la excavadora o unidad que deseas controlar/monitorear"
              >
                <option value={1} className="bg-slate-900 text-white font-medium">Unidad #1 (Exhibición)</option>
                <option value={2} className="bg-slate-900 text-amber-400 font-medium">Unidad #2 (Cliente)</option>
              </select>
            </div>
          </div>

          {/* TRES INDICADORES INDEPENDIENTES DE ESTADO + ACCIONES */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {/* Indicador 1: Servidor AWS · API 21 servicios */}
            {getApiStatusBadge()}

            {/* Indicador 2: Amazon RDS MySQL */}
            <span
              className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                rdsHealthy
                  ? 'bg-emerald-950/80 text-emerald-400 border-emerald-500/30'
                  : 'bg-rose-950/80 text-rose-400 border-rose-500/30'
              }`}
              title="Amazon RDS MySQL: Diagnóstico de disponibilidad de base de datos"
            >
              <Database className="w-2.5 h-2.5" />
              RDS: <strong>{rdsHealthy ? 'Disponible' : 'Error'}</strong>
            </span>

            {/* Indicador 3: WebSocket WSS en navegador (misma lógica de presentación y estado que Práctica 5.4) */}
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                wsStatus === 'connected'
                  ? 'bg-emerald-950/80 text-emerald-400 border-emerald-500/30'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
              title={`WebSocket WSS (${wsStatus}): Conexión en tiempo real del navegador con el backend`}
            >
              <Wifi className="w-2.5 h-2.5" />
              WSS:{' '}
              <strong>
                {wsStatus === 'connected' ? 'Conectado' : 'Desconectado'}
              </strong>
            </span>

            {/* Status Vehículo Microcontrolador (solo si está activo) */}
            <span
              className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                vehicleConnected
                  ? 'bg-cyan-950/80 text-cyan-400 border-cyan-500/30'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
              title="Estado reportado en base de datos del hardware ESP32"
            >
              <Activity className="w-2.5 h-2.5" />
              {vehicleConnected ? 'ESP32 Activo' : 'ESP32 Espera'}
            </span>

            {/* Botón Pantalla Completa (Mobile First) */}
            {onToggleFullscreen && (
              <button
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Salir de Pantalla Completa' : 'Modo Pantalla Completa'}
                className={`p-1.5 rounded-lg border transition-all flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                  isFullscreen
                    ? 'bg-amber-500 text-black border-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.4)]'
                    : 'bg-slate-800 text-amber-400 border-amber-500/30 hover:bg-slate-700 hover:text-amber-300'
                }`}
              >
                {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{isFullscreen ? 'Salir' : 'Fullscreen'}</span>
              </button>
            )}

            {/* Teclado Toggle (relevante en Control y Gemelo Digital) */}
            {(activeTab === 'control' || activeTab === 'twin') && (
              <button
                onClick={() => setKeyboardEnabled(!keyboardEnabled)}
                title={keyboardEnabled ? 'Controles de teclado ACTIVADOS' : 'Controles de teclado DESACTIVADOS'}
                className={`p-1.5 rounded-lg border transition-all cursor-pointer ${
                  keyboardEnabled
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-400'
                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Configuración Server */}
            <button
              onClick={() => setShowConfig(true)}
              title="Configuración de endpoints AWS / Local"
              className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Modal de Configuración */}
      {showConfig && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl relative">
            <button
              onClick={() => setShowConfig(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-lg font-bold text-white flex items-center gap-2 mb-1">
              <Settings className="w-5 h-5 text-amber-400" />
              Configuración de Conexión
            </h3>
            <p className="text-xs text-slate-400 mb-5">
              Ajusta las direcciones de tu backend en AWS EC2 o entorno local.
            </p>

            <div className="space-y-4">
              {/* Detección de entorno */}
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                <div className="flex items-center justify-between text-slate-400">
                  <span>Entorno detectado:</span>
                  {isGitHubPages() ? (
                    <span className="font-semibold text-sky-400 bg-sky-950/60 px-2 py-0.5 rounded border border-sky-800/40">
                      🌐 GitHub Pages (vía Puente Vercel)
                    </span>
                  ) : isVercel() ? (
                    <span className="font-semibold text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800/40">
                      ▲ Vercel (Proxy Serverless Activo)
                    </span>
                  ) : (
                    <span className="font-semibold text-amber-400 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/40">
                      💻 Desarrollo Local (Vite Proxy)
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  ID de Vehículo
                </label>
                <input
                  type="number"
                  value={vehiculoId}
                  onChange={(e) => setVehiculoId(Number(e.target.value) || 1)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500 font-mono"
                  min="1"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  URL Base HTTP (API REST)
                </label>
                <input
                  type="text"
                  value={tempApi}
                  onChange={(e) => setTempApi(e.target.value)}
                  placeholder="https://tu-instancia-ec2.compute.amazonaws.com"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500 font-mono"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  En Vercel/Local usa <code className="text-amber-400">/api</code>. En GitHub Pages usa la URL de tu puente Vercel.
                </span>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setTempApi('/api');
                    setTempWs('');
                  }}
                  className="text-[11px] px-2.5 py-1 rounded bg-slate-800 text-amber-400 hover:bg-slate-750 border border-slate-700 font-medium"
                >
                  ⚡ Proxy Local / Vercel (/api)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const defaultBridge = (import.meta.env.VITE_VERCEL_BRIDGE_URL || 'https://iot-retroexcavadora-ws.vercel.app').replace(/\/$/, '');
                    setTempApi(defaultBridge.endsWith('/api') ? defaultBridge : `${defaultBridge}/api`);
                    setTempWs('wss://54.82.137.170');
                  }}
                  className="text-[11px] px-2.5 py-1 rounded bg-slate-800 text-sky-400 hover:bg-slate-750 border border-slate-700 font-medium"
                >
                  🌉 Puente Vercel (GitHub Pages)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTempWs('wss://54.82.137.170');
                  }}
                  className="text-[11px] px-2.5 py-1 rounded bg-slate-800 text-slate-300 hover:bg-slate-750 border border-slate-700"
                >
                  WSS AWS Directo
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  URL Base WebSocket (WSS / WS)
                </label>
                <input
                  type="text"
                  value={tempWs}
                  onChange={(e) => setTempWs(e.target.value)}
                  placeholder="wss://tu-instancia-ec2.compute.amazonaws.com"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500 font-mono"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Ej: ws://localhost:8000 o wss://tu-ec2-url.com
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 mt-6">
              <button
                type="button"
                onClick={() => {
                  localStorage.clear();
                  sessionStorage.clear();
                  window.location.reload();
                }}
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-rose-950/80 text-rose-400 hover:bg-rose-900/80 border border-rose-800/60 transition-colors"
                title="Borra tokens expirados, sesiones y configuraciones guardadas en el navegador"
              >
                🧹 Limpiar Almacenamiento
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowConfig(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveConfig}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-black hover:bg-amber-400 transition-colors shadow-lg shadow-amber-500/20"
                >
                  Guardar y Recargar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
