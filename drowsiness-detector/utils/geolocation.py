"""
File: utils/geolocation.py

Purpose:
    Provide helper functions to fetch the real geographic coordinates of the host machine
    and reverse-geocode them to get a full detailed location name.
    Supports Windows native Location Services and fallback config overrides.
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
    Returns:
        tuple: (latitude, longitude) or (None, None)
    """
    ps_script = (
        "Add-Type -AssemblyName System.Device; "
        "$watcher = New-Object System.Device.Location.GeoCoordinateWatcher; "
        "$watcher.Start(); "
        "$timeout = 0; "
        "while ((($watcher.Status -ne 'Ready') -or ($watcher.Position.Location.IsUnknown)) -and ($watcher.Permission -ne 'Denied') -and ($timeout -lt 80)) { "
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
    
    # Resolve absolute path to powershell.exe on Windows to prevent WinError 2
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
            timeout=10.0
        )
        output = res.stdout.strip()
        if output and "," in output:
            parts = output.split(",")
            lat = float(parts[0])
            lon = float(parts[1])
            return lat, lon
        else:
            print(f"[Geolocation] Windows Location API status: {output}")
    except Exception as e:
        print(f"[Geolocation] Windows Location API check skipped or failed: {e}")
    return None, None

def load_env_coordinate(key: str) -> float:
    """
    Load a coordinate float value from environment variables or backend/.env.
    """
    # 1. Try environment variable
    val = os.environ.get(key)
    if val:
        try:
            return float(val)
        except ValueError:
            pass

    # 2. Try parsing backend/.env file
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
    """
    Perform reverse geocoding using OpenStreetMap Nominatim API
    to get the full detailed address.
    """
    url = f"https://nominatim.openstreetmap.org/reverse?lat={lat}&lon={lon}&format=json"
    try:
        # Custom User-Agent to conform to OSM Nominatim usage policy
        req = urllib.request.Request(
            url, 
            headers={'User-Agent': 'DrivkoPassengerSafetyPortal/1.0 (contact@drivko.com)'}
        )
        with urllib.request.urlopen(req, timeout=5.0) as response:
            data = json.loads(response.read().decode('utf-8'))
            display_name = data.get("display_name")
            if display_name:
                return display_name
    except Exception as e:
        print(f"[Geolocation] Reverse geocoding failed: {e}")
    return None

def resolve_host_location():
    """
    Fetch the real coordinates and location name of the host machine.
    Tries Windows Location platform first, then .env overrides, then IP-based lookup.
    
    Returns:
        tuple: (latitude, longitude, location_name)
    """
    # 1. Attempt to resolve via Windows native Location API
    print("[Geolocation] Attempting to resolve position via Windows Location services...")
    win_lat, win_lon = get_windows_location()
    if win_lat is not None and win_lon is not None:
        print(f"[Geolocation] Resolved via Windows Location API: {win_lat}, {win_lon}")
        full_address = reverse_geocode_coordinates(win_lat, win_lon)
        if full_address:
            loc_name = full_address
        else:
            loc_name = f"Resolved Windows Position ({win_lat}, {win_lon})"
        print(f"[Geolocation] Resolved Host Location: {loc_name} ({win_lat}, {win_lon})")
        return win_lat, win_lon, loc_name

    # 2. Check for manual coordinate overrides in configuration (fallback)
    configured_lat = load_env_coordinate("REAL_LATITUDE")
    configured_lon = load_env_coordinate("REAL_LONGITUDE")
    
    if configured_lat is not None and configured_lon is not None:
        print(f"[Geolocation] Using fallback configured coordinates: {configured_lat}, {configured_lon}")
        full_address = reverse_geocode_coordinates(configured_lat, configured_lon)
        if full_address:
            loc_name = full_address
        else:
            loc_name = f"Configured Location ({configured_lat}, {configured_lon})"
        print(f"[Geolocation] Resolved Host Location: {loc_name} ({configured_lat}, {configured_lon})")
        return configured_lat, configured_lon, loc_name

    # 3. Fallback to public IP-based geolocation lookup
    url = "http://ip-api.com/json"
    try:
        print("[Geolocation] Falling back to IP-based geolocation lookup...")
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'})
        with urllib.request.urlopen(req, timeout=5.0) as response:
            data = json.loads(response.read().decode('utf-8'))
            if data.get("status") == "success":
                lat = float(data.get("lat"))
                lon = float(data.get("lon"))
                
                # Perform reverse geocoding to resolve the full address
                print(f"[Geolocation] IP coordinates resolved: {lat}, {lon}. Querying reverse geocoding...")
                full_address = reverse_geocode_coordinates(lat, lon)
                
                if full_address:
                    loc_name = full_address
                else:
                    city = data.get("city")
                    region = data.get("regionName")
                    country = data.get("country")
                    parts = [p for p in [city, region, country] if p]
                    loc_name = ", ".join(parts) if parts else "Real Geolocation"
                
                print(f"[Geolocation] Resolved Host Location: {loc_name} ({lat}, {lon})")
                return lat, lon, loc_name
            else:
                print(f"[Geolocation] IP-API returned error: {data.get('message')}")
    except Exception as e:
        print(f"[Geolocation] Failed to resolve host location via {url}: {e}")
        
    # Fallback to Bengaluru defaults if offline or request fails
    fallback_lat = 12.9716
    fallback_lon = 77.5946
    fallback_name = "Bengaluru, Karnataka, India (Offline Fallback)"
    print(f"[Geolocation] Falling back to: {fallback_name} ({fallback_lat}, {fallback_lon})")
    return fallback_lat, fallback_lon, fallback_name
