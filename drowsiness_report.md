# Project Evolution & Contributions Report: Drowsiness Camera System

This report summarizes the development history, architecture evolution, and my specific contributions to the **Drowsiness Detection AI Camera Project**. It compares the initial driver-focused code completed by Akash with the optimizations, enhancements, and the final passenger-focused safety monitoring system that **I implemented**.

---

## 1. Baseline State (Work Completed by Akash)
Before I began, the project was structured as a local, driver-only drowsiness monitor. The initial repository consisted of:
*   **15 Core Vision Modules**: Basic python modules for webcam frame capture, face landmark extraction using MediaPipe, and simple math calculations to detect eye blinks, yawns, and shoulder-based slumping.
*   **Driver-Only Backend**: A FastAPI server with 3 database tables (`drivers`, `driving_sessions`, `telemetry_events`) designed solely to register drivers and log telemetry alerts.
*   **Driver Mobile Screens**: A simple mobile layout featuring driver login, a driver dashboard with telemetry gauges, and a driving history list.

---

## 2. My Contributions: Driver System Optimizations & Enhancements
I took over the project to improve stability, fix critical bugs, and implement advanced features. My work in this phase included:

### A. Environment Stability & Backend Fixes
*   **I downgraded Python** on my development machine to version `3.11.9` to solve installation and version conflicts with MediaPipe.
*   **I resolved dependency crashes** between the `bcrypt` and `passlib` libraries in the backend, ensuring stable server startup.
*   **I implemented direct bcrypt hashing** to resolve login crashes and maintain Python 3.12 compatibility.
*   **I set default database schema values** in the backend configuration to prevent `422 validation errors` from crashing the server when telemetry fields were left empty.

### B. Camera, Low-Light, and Night-Vision Upgrades
*   **I built a pixel-level grayscale camera toggle** in the web app utilizing canvas pixel manipulation. This provides native support for infrared (IR) night-vision streams.
*   **I developed custom canvas-based CLAHE contrast enhancement** to dynamically improve brightness and contrast. This enables the face landmark detector to accurately track facial nodes in pitch-dark or low-light situations.

### C. Smart Telemetry & GPS Logging
*   **I integrated mobile GPS coordinates retrieval** with webcam logs, implementing concurrency locks to prevent application crashes.
*   **I optimized the telemetry logging system** to prevent database clogging by only saving persistent alert records when status transitions occur, rather than writing continuous rows for normal driving.
*   **I structured batch updates** to send GPS and safety data in groups of 5 seconds to ensure alerts and location points are recorded reliably.
*   **I fixed a persistent vibration bug** where the mobile device continued to vibrate after clicking the "STOP SYSTEM" action.

### D. Safety Score Engine & Reporting
*   **I developed a Driver Safety Score engine** that calculates real-time scores (0-100) based on weighted alert penalties, scaled by the driving duration.
*   **I defined user-friendly safety levels**: Excellent (90+), Good (75-89), Needs Attention (60-74), and High Risk (under 60).
*   **I built a complete reporting service** ([ReportService](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/report_service.py)) to aggregate driving sessions, durations, alerts, and safety grades.
*   **I implemented a new Reports Screen** in the mobile app to display summaries and session analytics.

---

## 3. My Contributions: Relational Database Redesign & Pivot to Passenger System
Following a project review, I pivoted the architecture from a driver self-monitor to an active **Passenger-focused monitoring system**, allowing passengers to check the live fatigue status of their bus driver.

### A. Relational Database Re-Architecture
To support this passenger flow, **I modified the database schema** ([supabase_schema.sql](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/backend/supabase_schema.sql)) by creating **4 new tables** and updating existing relations:
1.  `passengers`: Stores passenger registration accounts.
2.  `trips`: Tracks vehicle IDs, routes, start/end times, and trip statuses (PENDING, ACTIVE, COMPLETED, CANCELLED).
3.  `passenger_trip_details` (Trip Manifest): Stores ticket references including PNR Number, Ticket Number, and Serial Number.
4.  `trip_access_sessions`: Logs security audits whenever passengers access trip data.
5.  *Updated Table*: Altered the `driving_sessions` table to link with the active trip via `trip_id` and made the driver ID optional.
6.  *Security Configuration*: **I disabled Row-Level Security (RLS) policies** to simplify database deployment and migrations.

### B. Passenger APIs & Ticket Verification
*   **I developed passenger registration and login APIs** under [passengers.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/backend/routes/passengers.py).
*   **I created ticket verification routes** in [trips.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/backend/routes/trips.py) to validate passenger access using their PNR, Ticket, or Serial numbers.
*   **I developed the Passenger Dashboard API** to aggregate active trip details, driver safety status, vehicle speed, and route details.
*   **I implemented automatic trip lookup logic** in the python camera detector. On startup, the detector looks up the vehicle ID and automatically links the telemetry stream to the active trip.

### C. Redesigned Passenger Mobile Application
*   **I built the Passenger Verification Screen** ([VerifyScreen.tsx](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/mobile-app/src/screens/VerifyScreen.tsx)) from scratch, allowing ticket lookup.
*   **I modified the Dashboard Screen** ([DashboardScreen.tsx](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/mobile-app/src/screens/DashboardScreen.tsx)) to retrieve and display the passenger's name from their ticket data, along with real-time driver warnings.
*   **I overhauled the History Screen** ([HistoryScreen.tsx](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/mobile-app/src/screens/HistoryScreen.tsx)) to display simplified safety badges (**Safe Ride**, **Caution Ride**, and **Unsafe Ride**) rather than complex numeric scores.
*   **I built a Passenger-Friendly Reports Screen** ([ReportsScreen.tsx](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/mobile-app/src/screens/ReportsScreen.tsx)) displaying clear ride durations, warning tallies, and sleep events.

### D. Advanced Face Mesh Posture Tracking
*   **I re-engineered the posture tracking system** in [upper_body_pose_detector.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/upper_body_pose_detector.py). I replaced the shoulder-based tracking (which broke when shoulders were out of frame) with face mesh landmark calculations (tracking roll, pitch, and yaw of the head).
*   **I centralized configuration controls** in [config.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/config.py), adding eye and posture toggle switches.
*   **I added hysteresis memory controls** to prevent alerts from clearing on minor head movements or brief tracking loss.

### E. Code Organization & Cloud Deployments
*   **I reorganized the project folder structure**, grouping all detection scripts into the `drowsiness-detector` folder for cleaner code segregation.
*   **I deployed the backend service on Render** with custom domain configurations, and **I deployed both frontends on Vercel**, successfully verifying email notification triggers.
*   **I completed cross-device testing** across two computers to verify live telemetry stream syncing.

---

## 4. Summary of Current Project Modules
The table below catalogues the **15 active modules** in the `drowsiness-detector/modules` directory, highlighting the files I added or re-wrote:

| Module File | Origin | Simple Description |
| :--- | :--- | :--- |
| [video_stream.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/video_stream.py) | Akash | Captures raw video frames from the webcam. |
| [frame_preprocessor.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/frame_preprocessor.py) | Akash | Prepares frames and applies low-light CLAHE enhancement. |
| [face_mesh_detector.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/face_mesh_detector.py) | Akash | Initializes MediaPipe face tracker. |
| [landmark_extractor.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/landmark_extractor.py) | Akash | Maps out facial points. |
| [eye_features.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/eye_features.py) | Akash | Calculates eye opening size (EAR). |
| [blink_detector.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/blink_detector.py) | Akash | Tracks and counts normal blinks. |
| [perclos_tracker.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/perclos_tracker.py) | Akash | Calculates percentage of time eyes remain closed. |
| [mouth_features.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/mouth_features.py) | Akash | Calculates mouth opening size (MAR) to track yawning. |
| [stable_fatigue_monitor.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/stable_fatigue_monitor.py) | Akash | Manages alerts and filters brief eye blinks from alarms. |
| [upper_body_pose_detector.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/upper_body_pose_detector.py) | **Re-written** | Tracks head drops, nods, and tilts using face mesh landmarks. |
| [supabase_connector.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/supabase_connector.py) | **New** | Establishes direct client connection to database. |
| [session_service.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/session_service.py) | **New** | Validates session statuses and handles active trip checks. |
| [telemetry_service.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/telemetry_service.py) | **New** | Controls telemetry sending, scoring updates, and event logging. |
| [safety_score_service.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/safety_score_service.py) | **New** | Computes safety score (0-100) and alert rates for sessions. |
| [report_service.py](file:///c:/drowsiness_ai_camera/Driver%20Drowsiness%20Detection%20Project%20V3/Driver%20Drowsiness%20Detection%20Project_V5/drowsiness-detector/modules/report_service.py) | **New** | Aggregates logs to generate metrics and grade summaries. |

---

## 5. Current Project Status
The project is currently **fully operational and deployed**:
*   The API server and database schema are live on cloud services (Render & Supabase).
*   The passenger app supports secure registration, login, and PNR/ticket verification.
*   The camera detector executes real-time passenger telemetry with robust night-vision features and head posture monitoring.
