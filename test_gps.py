import sys
import os

# Append current directory to import modules
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from utils.geolocation import get_windows_location, resolve_host_location

def main():
    print("=== TESTING WINDOWS LOCATION SERVICES ACCESS ===")
    
    print("\n1. Testing Windows Location Services via PowerShell...")
    lat, lon = get_windows_location()
    
    if lat is not None and lon is not None:
        print(f"SUCCESS: Resolved coordinates natively: Latitude: {lat}, Longitude: {lon}")
    else:
        print("FAILED: Could not retrieve coordinates from Windows Location services.")
        print("\nCommon reasons and fixes:")
        print("---------------------------")
        print("1. Location Services is OFF in Windows Settings.")
        print("   Fix: Go to Settings > Privacy & Security > Location. Turn 'Location services' ON.")
        print("2. Desktop Apps are blocked from accessing location.")
        print("   Fix: Scroll down in the Location settings page and ensure 'Allow desktop apps to access your location' is turned ON.")
        print("3. Windows took too long to lock onto a Wi-Fi signature.")
        print("   Fix: Try running the script again after a few seconds.")
        
    print("\n2. Testing resolve_host_location() complete pipeline...")
    lat, lon, addr = resolve_host_location()
    print(f"Final Resolved Location: {addr}")
    print(f"Final Coordinates: ({lat}, {lon})")

if __name__ == "__main__":
    main()
