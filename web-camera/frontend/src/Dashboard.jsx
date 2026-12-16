import { useEffect, useRef, useState } from "react";

/* =================================================================
   CONFIG: adjust these to match your backend
================================================================= */
const WS_URL =
  //import.meta.env.VITE_WS_URL || "wss://18.61.2.110/ws/drowsiness";
  import.meta.env.VITE_WS_URL || "ws://localhost:8001";
const FRAME_INTERVAL_MS = 100; // how often a frame is sent (100 ms = 10 fps)
const SEND_WIDTH = 640; // frames are downscaled to this width before sending
const JPEG_QUALITY = 0.7;
const MAX_BUFFERED_BYTES = 1_000_000; // skip frames if the socket is backed up

// Used only for the derived cards and the progress bars
const EAR_CLOSED = 0.21; // EAR below this = eyes closed (no longer used)
const YAWN_MAR = 0.6; // MAR above this = yawn (no longer used)
const LATERAL_WARN = 20; // lateral shift above this = "Drifting"

// Browser alarm sound (plays while the backend sends alarm: true)
const ALARM_TONE_HZ = 1000; // pitch of each beep
const ALARM_VOLUME = 0.15; // 0 to 1
const ALARM_BEEP_MS = 200; // length of each beep
const ALARM_PERIOD_MS = 400; // one beep every 400 ms
const ALARM_HOLD_MS = 1500; // keeps sounding this long after the last alarm: true

// Face mesh style: "dots" (all 468 points), "contours" (connected outlines)
// or "both". Change this one value to switch.
const MESH_STYLE = "dots";
const MESH_POINT_RADIUS = 1.5;

// Face mesh colours by status, and the contour outlines (MediaPipe landmark indices)
const MESH_COLORS = {
  ok: "#00ff00",
  idle: "#00ff00",
  warn: "#f0b04a",
  danger: "#ef5350",
};

const MESH_CONTOURS = [
  // Face oval
  {
    close: true,
    idx: [
      10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365,
      379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93,
      234, 127, 162, 21, 54, 103, 67, 109,
    ],
  },
  // Eyebrows
  { close: true, idx: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46] },
  { close: true, idx: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276] },
  // Eyes
  {
    close: true,
    idx: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  },
  {
    close: true,
    idx: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
  },
  // Lips (outer and inner)
  {
    close: true,
    idx: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
  },
  {
    close: true,
    idx: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
  },
  // Nose bridge and base
  { close: false, idx: [168, 6, 197, 195, 5, 4, 1] },
  { close: false, idx: [98, 97, 2, 326, 327] },
];

// Value that fills each progress bar to 100 %
const BAR_MAX = {
  ear: 0.4,
  mar: 1,
  lateral: 50,
  blink: 40,
  perclos: 100,
  closure: 3,
  yawns: 5,
};

const IDLE_DATA = {
  status: "OFFLINE",
  reason: "System Standby",
  ear: 0,
  mar: 0,
  perclos: 0,
  alarm: false,
  blink_rate: 0,
  lateral_shift: 0,
  eye_closure: 0,
  yawns: 0,
  face_landmarks: [],
};

const CONNECTION_LABEL = {
  connecting: "CONNECTING",
  connected: "ACTIVE",
  reconnecting: "SERVER OFFLINE",
};

const CAMERA_MESSAGE = {
  off: "Camera is off. Press Start monitoring to turn it on.",
  starting: "Turning on the camera…",
  blocked:
    "Camera access is blocked. Allow the camera for this site, then press Start monitoring again.",
  error:
    "No camera was found, or another app is using it. Connect a camera and press Start monitoring again.",
  unsupported:
    "This browser can't open the camera here. Open the dashboard over HTTPS.",
};

/* =================================================================
   Helpers
================================================================= */
function toneFor(status, alarm) {
  if (alarm) return "danger";
  const s = String(status || "").toUpperCase();
  if (s === "HIGH RISK") return "danger";
  if (s === "WARNING") return "warn";
  if (s === "OFFLINE" || s === "STANDBY" || s === "ANALYSING") return "idle";
  return "ok";
}

function fmt(value, digits) {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return "--";
  if (digits === undefined) return Number.isInteger(n) ? String(n) : n.toFixed(1);
  return n.toFixed(digits);
}

function ratio(value, max) {
  const n = Math.abs(Number(value));
  if (!Number.isFinite(n) || !max) return 0;
  return Math.min(1, n / max);
}

function readTheme() {
  try {
    return localStorage.getItem("das-theme") || "dark";
  } catch {
    return "dark";
  }
}

const cameraSupported =
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/* =================================================================
   Dashboard
================================================================= */
function Dashboard() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null); // hidden: used only to capture frames to send
  const meshCanvasRef = useRef(null); // visible: face mesh overlay on top of the video
  const feedRef = useRef(null);
  const wsRef = useRef(null);
  const streamRef = useRef(null); // the open webcam stream
  const audioCtxRef = useRef(null); // browser audio for the alarm
  const monitoringRef = useRef(false);

  // Trackers for the derived "Eye closure" and "Yawns (60s)" cards
  const closedSinceRef = useRef(0);
  const inYawnRef = useRef(false);
  const yawnTimesRef = useRef([]);

  const [monitoring, setMonitoring] = useState(false);
  const [connection, setConnection] = useState("connecting");
  const [camera, setCamera] = useState(cameraSupported ? "off" : "unsupported");
  const [resolution, setResolution] = useState("--");
  const [gray, setGray] = useState(false);
  const [muted, setMuted] = useState(false);
  const [alarmSounding, setAlarmSounding] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [theme, setTheme] = useState(readTheme);
  const [clock, setClock] = useState(() => new Date());
  const [data, setData] = useState(IDLE_DATA);

  const alarmOn = monitoring && Boolean(data.alarm);

  /* ---------- Face mesh drawing ---------- */
  // Uses refs only, so it is safe to call from the WebSocket handler.
  const clearFaceMesh = () => {
    const canvas = meshCanvasRef.current;
    if (!canvas) return;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  };

  const drawFaceMesh = (landmarks, frameW, frameH, color = MESH_COLORS.ok) => {
    const canvas = meshCanvasRef.current;
    if (!canvas) return;

    // Match the canvas to the frame the backend analysed, so the
    // pixel coordinates line up. CSS then scales it over the video.
    const w = Number(frameW) || videoRef.current?.videoWidth || 640;
    const h = Number(frameH) || videoRef.current?.videoHeight || 480;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!Array.isArray(landmarks) || landmarks.length === 0) return;

    // ---- Dots: every landmark as a small circle ----
    if (MESH_STYLE === "dots" || MESH_STYLE === "both") {
      ctx.fillStyle = color;
      const r = Math.max(MESH_POINT_RADIUS, w / 640 * MESH_POINT_RADIUS);

      for (const point of landmarks) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ---- Contours: connected outlines ----
    if (MESH_STYLE === "dots") return;

    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, w / 640);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    for (const contour of MESH_CONTOURS) {
      ctx.beginPath();
      let started = false;

      for (const i of contour.idx) {
        const p = landmarks[i];
        if (!p) continue;

        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }

      if (started && contour.close) ctx.closePath();
      ctx.stroke();
    }
  };

  /* ---------- Theme ---------- */
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("das-theme", theme);
    } catch {
      /* storage unavailable */
    }
  }, [theme]);

  /* ---------- Clock ---------- */
  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  /* ---------- Fullscreen state ---------- */
  useEffect(() => {
    const onChange = () =>
      setIsFullscreen(document.fullscreenElement === feedRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  /* ---------- Release camera and audio when the page closes ---------- */
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      audioCtxRef.current?.close().catch(() => { });
      audioCtxRef.current = null;
    };
  }, []);

  /* ---------- WebSocket (auto-reconnects) ---------- */
  useEffect(() => {
    let disposed = false;
    let retryTimer = null;
    let attempt = 0;

    // No longer called: the backend now provides eye_closure and yawns.
    // Safe to delete this whole function.
    const deriveExtras = (result) => {
      return {
        // If the backend ever sends these fields, its values win
        eye_closure: result.eye_closure ?? 0,
        yawns: result.yawns ?? 0,
      };
    };

    const connect = () => {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setConnection("connected");
      };

      ws.onmessage = (event) => {
        if (!monitoringRef.current) return; // ignore late results after stop
        try {
          const result = JSON.parse(event.data);
          console.log("Detection Result:", result); // remove once everything works

          setData((prev) => ({ ...prev, ...result }));

          // Draw the mesh. An empty list (no face) clears the overlay.
          if (result.face_landmarks) {
            drawFaceMesh(
              result.face_landmarks,
              result.frame_width,
              result.frame_height,
              MESH_COLORS[toneFor(result.status, result.alarm)] || MESH_COLORS.ok
            );
          }
        } catch (err) {
          console.error("Could not read detection result", err);
        }
      };

      ws.onerror = (err) => console.error("WebSocket error", err);

      ws.onclose = () => {
        if (disposed) return;
        setConnection("reconnecting");
        const delay = Math.min(1000 * 2 ** attempt, 10000);
        attempt += 1;
        retryTimer = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      wsRef.current?.close();
    };
  }, []);

  /* ---------- Send frames while monitoring ---------- */
  useEffect(() => {
    if (!monitoring) return;

    const timer = setInterval(() => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ws = wsRef.current;

      if (!video || !canvas || !ws || ws.readyState !== WebSocket.OPEN) return;
      if (!video.videoWidth || !video.videoHeight) return;
      if (ws.bufferedAmount > MAX_BUFFERED_BYTES) return;

      const scale = Math.min(1, SEND_WIDTH / video.videoWidth);
      const sendW = Math.round(video.videoWidth * scale);
      const sendH = Math.round(video.videoHeight * scale);
      if (canvas.width !== sendW) canvas.width = sendW;
      if (canvas.height !== sendH) canvas.height = sendH;

      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);

      canvas.toBlob(
        (blob) => {
          if (blob && monitoringRef.current && ws.readyState === WebSocket.OPEN) {
            ws.send(blob);
          }
        },
        "image/jpeg",
        JPEG_QUALITY
      );
    }, FRAME_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [monitoring]);

  /* ---------- Alarm: hold briefly so it doesn't stutter ---------- */
  useEffect(() => {
    if (alarmOn) {
      setAlarmSounding(true);
      return;
    }
    if (!monitoring) {
      setAlarmSounding(false);
      return;
    }
    const id = setTimeout(() => setAlarmSounding(false), ALARM_HOLD_MS);
    return () => clearTimeout(id);
  }, [alarmOn, monitoring]);

  /* ---------- Alarm: pulsing beep while sounding ---------- */
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!alarmSounding || muted || !ctx) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => { });

    const beep = () => {
      const t = ctx.currentTime;
      const end = t + ALARM_BEEP_MS / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = ALARM_TONE_HZ;
      // Short fade in and out so each beep doesn't click
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(ALARM_VOLUME, t + 0.01);
      gain.gain.setValueAtTime(ALARM_VOLUME, end - 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(end + 0.01);
    };

    beep();
    const id = setInterval(beep, ALARM_PERIOD_MS);
    return () => clearInterval(id);
  }, [alarmSounding, muted]);

  /* ---------- Camera on / off ---------- */
  const startCamera = async () => {
    if (!cameraSupported) return false;
    if (streamRef.current) return true;

    setCamera("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });

      // Terminate was pressed while the camera was starting
      if (!monitoringRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCamera("ready");
      return true;
    } catch (err) {
      console.error("Camera error", err);
      setCamera(err?.name === "NotAllowedError" ? "blocked" : "error");
      return false;
    }
  };

  // Stopping every track releases the webcam and turns its light off
  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setResolution("--");
    setCamera(cameraSupported ? "off" : "unsupported");
  };

  /* ---------- Audio unlock (must run inside a click) ---------- */
  const unlockAudio = () => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtxRef.current) audioCtxRef.current = new AC();
    if (audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume().catch(() => { });
    }
  };

  /* ---------- Actions ---------- */
  const resetTrackers = () => {
    closedSinceRef.current = 0;
    inYawnRef.current = false;
    yawnTimesRef.current = [];
  };

  const startMonitoring = async () => {
    unlockAudio(); // first, while still inside the click
    resetTrackers();
    clearFaceMesh();
    monitoringRef.current = true;
    setMonitoring(true);
    setData({ ...IDLE_DATA, status: "ANALYSING", reason: "Turning on camera" });

    const ok = await startCamera();
    if (!monitoringRef.current) return; // Terminate was pressed meanwhile

    if (!ok) {
      monitoringRef.current = false;
      setMonitoring(false);
      setData({ ...IDLE_DATA, reason: "Camera unavailable" });
      return;
    }

    setData((prev) =>
      prev.status === "ANALYSING" ? { ...prev, reason: "Waiting for first result" } : prev
    );
  };

  const stopMonitoring = () => {
    monitoringRef.current = false;
    resetTrackers();
    setMonitoring(false);
    setAlarmSounding(false);
    stopCamera();
    clearFaceMesh();
    setData({ ...IDLE_DATA, reason: "Monitoring stopped" });
  };

  const toggleMute = () => {
    unlockAudio();
    setMuted((m) => !m);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else feedRef.current?.requestFullscreen?.();
  };

  /* ---------- Derived ---------- */
  const alarmActive = monitoring && alarmSounding;
  const tone = toneFor(data.status, alarmOn);
  const stable = Math.abs(Number(data.lateral_shift) || 0) <= LATERAL_WARN;
  const clockText = clock.toLocaleTimeString("en-GB", { hour12: false });

  return (
    <div className="app">
      {/* ======================= HEADER ======================= */}
      <header className="topbar panel">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            <span className="logo-ring">
              <span className="logo-core" />
            </span>
          </div>
          <div className="brand-text">
            <h1>AI Accident Prevention System</h1>
            <p>
              v2.4.1 <span className="sep">•</span> DAS MODULE
            </p>
          </div>
        </div>

        <div className="topbar-right">
          <div className="pill clock">
            <ClockIcon />
            {clockText}
          </div>

          <div className="theme-switch" role="group" aria-label="Theme">
            {[
              ["light", SunIcon, "Light theme"],
              ["dark", MoonIcon, "Dark theme"],
              ["system", MonitorIcon, "Match system theme"],
            ].map(([value, Icon, label]) => (
              <button
                key={value}
                type="button"
                className={theme === value ? "is-on" : ""}
                aria-pressed={theme === value}
                aria-label={label}
                title={label}
                onClick={() => setTheme(value)}
              >
                <Icon />
              </button>
            ))}
          </div>

          <div className={`pill conn conn--${connection}`} role="status">
            <span className="dot" />
            {CONNECTION_LABEL[connection]}
          </div>
        </div>
      </header>

      <main className="layout">
        {/* ======================= LEFT ======================= */}
        <div className="left">
          <section className="panel camera-panel">
            <div className="panel-title">
              <h2>Drowsiness Detection</h2>
              <span className={`live${monitoring ? " is-live" : ""}`}>
                <span className="dot" />
                {monitoring ? "LIVE" : camera === "ready" ? "PREVIEW" : "CAMERA OFF"}
              </span>
            </div>

            <div
              ref={feedRef}
              className={`feed${alarmActive ? " is-alarm" : ""}${gray ? " is-gray" : ""}`}
            >
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                onLoadedMetadata={(e) =>
                  setResolution(`${e.currentTarget.videoHeight}P`)
                }
              />

              {/* Hidden: used only to capture frames that are sent to the backend */}
              <canvas ref={canvasRef} hidden />

              {/* Visible: face mesh drawn on top of the video */}
              <canvas ref={meshCanvasRef} className="mesh-canvas" />

              <div className="feed-chips">
                <span className="chip">DRIVER CAMERA FEED</span>
                <span className="chip">
                  CAM-01 <span className="sep">•</span>{" "}
                  {camera === "ready" ? resolution : "OFF"}
                </span>
              </div>

              <div className="feed-actions">
                <button
                  type="button"
                  className={`feed-btn${muted ? " is-muted" : ""}`}
                  onClick={toggleMute}
                  aria-pressed={muted}
                  aria-label={muted ? "Unmute alarm sound" : "Mute alarm sound"}
                  title={muted ? "Unmute alarm sound" : "Mute alarm sound"}
                >
                  {muted ? <SoundOffIcon /> : <SoundOnIcon />}
                </button>
                <button
                  type="button"
                  className="feed-btn"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
                  title={isFullscreen ? "Exit full screen" : "Full screen"}
                >
                  {isFullscreen ? <MinimizeIcon /> : <MaximizeIcon />}
                </button>
              </div>

              {camera !== "ready" && (
                <div className="feed-message">
                  <CameraOffIcon />
                  <p>{CAMERA_MESSAGE[camera]}</p>
                </div>
              )}

              {alarmActive && (
                <div className="alarm-banner" role="alert">
                  DROWSINESS ALERT <span className="sep">•</span> DRIVER ATTENTION NEEDED
                </div>
              )}
            </div>
          </section>

          <section className="panel control-bar">
            <div className="ctl">
              <span className="eyebrow">Driver condition</span>
              <strong className={`ctl-value ctl-condition tone-${tone}`}>
                <span className="dot" />
                {data.status}
              </strong>
            </div>

            <div className="ctl ctl--grow">
              <span className="eyebrow">Diagnostic result</span>
              <strong className={`ctl-value ctl-reason tone-${tone}`} title={data.reason}>
                <span className="dot" />
                <span className="ellipsis">{data.reason}</span>
              </strong>
            </div>

            <div className="seg" role="group" aria-label="Camera colour">
              <button
                type="button"
                className={!gray ? "is-on" : ""}
                aria-pressed={!gray}
                onClick={() => setGray(false)}
              >
                RGB
              </button>
              <button
                type="button"
                className={gray ? "is-on" : ""}
                aria-pressed={gray}
                onClick={() => setGray(true)}
              >
                GRAY
              </button>
            </div>

            {monitoring ? (
              <button type="button" className="cta cta--stop" onClick={stopMonitoring}>
                <StopIcon />
                Terminate monitoring
              </button>
            ) : (
              <button
                type="button"
                className="cta cta--start"
                onClick={startMonitoring}
                disabled={camera === "unsupported"}
              >
                <PlayIcon />
                Start monitoring
              </button>
            )}
          </section>
        </div>

        {/* ======================= RIGHT ======================= */}
        <aside className="telemetry" aria-label="Driver telemetry">
          <TelemetryCard
            title="Eye Tracking"
            icon={<EyeIcon />}
            label="Eye aspect ratio"
            value={fmt(data.ear, 3)}
            fill={ratio(data.ear, BAR_MAX.ear)}
          />

          <TelemetryCard
            title="Mouth Tracking"
            icon={<MouthIcon />}
            label="Mouth aspect ratio"
            value={fmt(data.mar, 3)}
            fill={ratio(data.mar, BAR_MAX.mar)}
          />

          <div className="card card--stability">
            <div className="stab-head">
              <span className="icon-box" aria-hidden="true">
                <UserIcon />
              </span>
              <div className="stab-text">
                <span className="eyebrow">Stability feedback</span>
                <strong className={`stab-state tone-${stable ? "ok" : "warn"}`}>
                  {stable ? "Normal" : "Drifting"}
                </strong>
              </div>
            </div>
            <div className="card-foot">
              <div className="measure">
                <span className="measure-label">Lateral shift</span>
                <span className="measure-value is-light">{fmt(data.lateral_shift, 3)}</span>
              </div>
              <Bar fill={ratio(data.lateral_shift, BAR_MAX.lateral)} />
            </div>
          </div>

          <div className="stat-row">
            <StatCard
              title="Blink rate"
              unit="/MIN"
              value={fmt(data.blink_rate)}
              fill={ratio(data.blink_rate, BAR_MAX.blink)}
            />
            <StatCard
              title="PERCLOS"
              unit="% CLOSURE"
              value={`${fmt(data.perclos, 1)}%`}
              fill={ratio(data.perclos, BAR_MAX.perclos)}
            />
          </div>

          <div className="stat-row">
            <StatCard
              title="Eye closure"
              unit="SECONDS"
              value={`${fmt(data.eye_closure, 1)}s`}
              fill={ratio(data.eye_closure, BAR_MAX.closure)}
            />
            <StatCard
              title="Yawns (60s)"
              unit="COUNT"
              value={fmt(data.yawns)}
              fill={ratio(data.yawns, BAR_MAX.yawns)}
            />
          </div>
        </aside>
      </main>
    </div>
  );
}

/* =================================================================
   Cards
================================================================= */
function TelemetryCard({ title, icon, label, value, fill }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <span className="eyebrow">Telemetry</span>
          <h3 className="card-title">{title}</h3>
        </div>
        <span className="icon-box" aria-hidden="true">
          {icon}
        </span>
      </div>
      <div className="card-foot">
        <div className="measure">
          <span className="measure-label">{label}</span>
          <span className="measure-value">{value}</span>
        </div>
        <Bar fill={fill} />
      </div>
    </div>
  );
}

function StatCard({ title, unit, value, fill }) {
  return (
    <div className="card card--stat">
      <span className="eyebrow">{title}</span>
      <div className="card-foot">
        <div className="measure">
          <span className="measure-label is-upright">{unit}</span>
          <span className="measure-value is-light is-upright">{value}</span>
        </div>
        <Bar fill={fill} />
      </div>
    </div>
  );
}

function Bar({ fill }) {
  return (
    <div className="bar" aria-hidden="true">
      <span style={{ width: `${Math.round((fill || 0) * 100)}%` }} />
    </div>
  );
}

/* =================================================================
   Icons
================================================================= */
function Svg({ children, size = 18 }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const ClockIcon = () => (
  <Svg size={16}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);

const SunIcon = () => (
  <Svg size={16}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Svg>
);

const MoonIcon = () => (
  <Svg size={16}>
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
  </Svg>
);

const MonitorIcon = () => (
  <Svg size={16}>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M8 20h8M12 16v4" />
  </Svg>
);

const EyeIcon = () => (
  <Svg>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

const MouthIcon = () => (
  <Svg>
    <path d="M4 10c2.5 1.5 5.2 2.2 8 2.2s5.5-.7 8-2.2" />
    <path d="M5 11c1.2 4 3.8 6 7 6s5.8-2 7-6" />
  </Svg>
);

const UserIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="10" r="3" />
    <path d="M6.5 18.2c1.3-2 3.2-3 5.5-3s4.2 1 5.5 3" />
  </Svg>
);

const MaximizeIcon = () => (
  <Svg>
    <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />
  </Svg>
);

const MinimizeIcon = () => (
  <Svg>
    <path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3" />
  </Svg>
);

const SoundOnIcon = () => (
  <Svg>
    <path d="M11 5 6 9H3v6h3l5 4z" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  </Svg>
);

const SoundOffIcon = () => (
  <Svg>
    <path d="M11 5 6 9H3v6h3l5 4z" />
    <path d="m16 9 6 6M22 9l-6 6" />
  </Svg>
);

const CameraOffIcon = () => (
  <Svg size={30}>
    <path d="M2 2l20 20" />
    <path d="M9.5 5H14l2 2h3a2 2 0 0 1 2 2v8.5M16.5 19H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1" />
    <path d="M9.9 10.1a3 3 0 0 0 4 4" />
  </Svg>
);

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
    <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" />
  </svg>
);

const StopIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" rx="2" />
  </svg>
);

export default Dashboard;
