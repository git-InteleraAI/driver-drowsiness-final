"""
File: utils/geolocation.py

Purpose:
    Provide helper functions to fetch the real geographic coordinates of the host machine
    and reverse-geocode them to get a full detailed location name.
    Supports Windows native Location Services and fallback config overrides.
    OPTIMIZED: Aggressive timeouts to prevent startup hangs during offline operation.
"""

import urllib.request
import json
import urllib.error
import os
import subprocess

def get_windows_location():
    """
    Query the native Windows Location platform using PowerShell's GeoCoordinateWatcher.
    Resolves the PowerShell executable path robustly and waits until coordinates are fully resolved.
    """
    ps_script = (
        "Add-Type -AssemblyName System.Device; "
        "$watcher = New-Object System.Device.Location.GeoCoordinateWatcher; "
        "$watcher.Start(); "
        "$timeout = 0; "
        "while ((($watcher.Status -ne 'Ready') -or ($watcher.Position.Location.IsUnknown)) -and ($watcher.Permission -ne 'Denied') -and ($timeout -lt 25)) { "
        "    Start-Sleep -Milliseconds 100; "
        "    $timeout++; "
        "}; "
        "if ($watcher.Permission -eq 'Denied') { "
        "    Write-Output 'DENIED'; "
        "} else { "
        "    $pos = $watcher.Position.Location; "
        "    if ($pos.IsUnknown) { "
        "        Write-Output 'UNKNOWN'; "
        "    } else { "
        "        Write-Output \"$($pos.Latitude),$($pos.Longitude)\"; "
        "    } "
        "}; "
        "$watcher.Stop();"
    )
    
    powershell_bin = "powershell"
    system_root = os.environ.get("SystemRoot", "C:\\Windows")
    default_ps_path = os.path.join(system_root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    if os.path.exists(default_ps_path):
        powershell_bin = default_ps_path

    try:
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        res = subprocess.run(
            [powershell_bin, "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            startupinfo=startupinfo,
            timeout=3.5 # Aggressive timeout to prevent startup hangs
        )
        output = res.stdout.strip()
        if output and "," in output:
            parts = output.split(",")
            return float(parts[0]), float(parts[1])
        else:
            print(f"[Geolocation] Windows Location API status: {output}")
    except subprocess.TimeoutExpired:
        print("[Geolocation] Windows Location API timed out (3.5s).")
    except Exception as e:
        print(f"[Geolocation] Windows Location API check failed: {e}")
        
    return None, None

def load_env_coordinate(key: str) -> float:
    """Load a coordinate float value from environment variables or backend/.env."""
    val = os.environ.get(key)
    if val:
        try:
            return float(val)
        except ValueError:
            pass

    try:
        module_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        env_path = os.path.join(module_dir, "..", "backend", ".env")
        if os.path.exists(env_path):
            with open(env_path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    if "=" in line:
                        parts = line.split("=", 1)
                        if parts[0].strip() == key:
                            return float(parts[1].strip().strip('"').strip("'"))
    except Exception as e:
        print(f"[Geolocation] Warning parsing .env for {key}: {e}")
    return None

def reverse_geocode_coordinates(lat: float, lon: float) -> str:
    """Perform reverse geocoding using OpenStreetMap Nominatim API."""
    url = f"https://nominatim.openstreetmap.org/reverse?lat={lat}&lon={lon}&format=json"
    try:
        req = urllib.request.Request(
            url, 
            headers={'User-Agent': 'DrivkoPassengerSafetyPortal/1.0 (contact@drivko.com)'}
        )
        # Ultra-short timeout. If internet is spotty, don't block the camera pipeline
        with urllib.request.urlopen(req, timeout=2.0) as response:
            data = json.loads(response.read().decode('utf-8'))
            return data.get("display_name")
    except Exception as e:
        print(f"[Geolocation] Reverse geocoding failed/timed out: {e}")
    return None

def resolve_host_location():
    """
    Fetch the real coordinates and location name of the host machine.
    Tries Windows Location platform first, then .env overrides, then IP-based lookup.
    """
    print("[Geolocation] Resolving position...")
    win_lat, win_lon = get_windows_location()
    
    if win_lat is not None and win_lon is not None:
        loc_name = reverse_geocode_coordinates(win_lat, win_lon) or f"Resolved Windows Position ({win_lat}, {win_lon})"
        print(f"[Geolocation] Resolved: {loc_name}")
        return win_lat, win_lon, loc_name

    configured_lat = load_env_coordinate("REAL_LATITUDE")
    configured_lon = load_env_coordinate("REAL_LONGITUDE")
    
    if configured_lat is not None and configured_lon is not None:
        loc_name = reverse_geocode_coordinates(configured_lat, configured_lon) or f"Configured Location ({configured_lat}, {configured_lon})"
        print(f"[Geolocation] Used Fallback Config: {loc_name}")
        return configured_lat, configured_lon, loc_name

    url = "http://ip-api.com/json"
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=3.0) as response:
            data = json.loads(response.read().decode('utf-8'))
            if data.get("status") == "success":
                lat = float(data.get("lat"))
                lon = float(data.get("lon"))
                loc_name = reverse_geocode_coordinates(lat, lon)
                
                if not loc_name:
                    parts = [p for p in [data.get("city"), data.get("regionName"), data.get("country")] if p]
                    loc_name = ", ".join(parts) if parts else "Real Geolocation"
                
                print(f"[Geolocation] IP Resolved: {loc_name}")
                return lat, lon, loc_name
    except Exception as e:
        print(f"[Geolocation] IP lookup failed/timed out: {e}")
        
    fallback_lat, fallback_lon = 12.9716, 77.5946
    fallback_name = "Bengaluru, Karnataka, India (Offline Fallback)"
    print(f"[Geolocation] Using Offline Fallback: {fallback_name}")
    return fallback_lat, fallback_lon, fallback_name