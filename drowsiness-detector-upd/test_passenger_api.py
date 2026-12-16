"""
File: test_passenger_api.py

Purpose:
    Verify the passenger authentication and trip verification routes.
    Ensure the FastAPI backend is running locally at http://127.0.0.1:8000 before executing.
"""

import requests
import time

BASE_URL = "http://127.0.0.1:8000/api"

# Unique email to prevent conflict if run multiple times
timestamp = int(time.time())
email = f"passenger_{timestamp}@test.com"
password = "TestPassword123"
name = "Test Passenger"

def run_tests():
    print("=== STARTING PASSENGER API TESTS ===")

    # 1. Test Registration
    reg_url = f"{BASE_URL}/auth/passenger/register"
    reg_data = {
        "name": name,
        "email": email,
        "password": password
    }
    print(f"\n1. POST {reg_url}")
    try:
        res = requests.post(reg_url, json=reg_data)
        print(f"Status Code: {res.status_code}")
        print(f"Response: {res.json()}")
        assert res.status_code == 201, "Registration failed"
    except Exception as e:
        print(f"Error during registration: {e}")
        return

    # 2. Test Login
    login_url = f"{BASE_URL}/auth/passenger/login"
    login_data = {
        "email": email,
        "password": password
    }
    print(f"\n2. POST {login_url}")
    try:
        res = requests.post(login_url, json=login_data)
        print(f"Status Code: {res.status_code}")
        login_res = res.json()
        print(f"Response: {login_res}")
        assert res.status_code == 200, "Login failed"
        token = login_res["access_token"]
        passenger_id = login_res["passenger_id"]
    except Exception as e:
        print(f"Error during login: {e}")
        return

    headers = {
        "Authorization": f"Bearer {token}"
    }

    # 3. Test Profile Profile (GET /me)
    me_url = f"{BASE_URL}/auth/passenger/me"
    print(f"\n3. GET {me_url}")
    try:
        res = requests.get(me_url, headers=headers)
        print(f"Status Code: {res.status_code}")
        print(f"Response: {res.json()}")
        assert res.status_code == 200, "Profile check failed"
    except Exception as e:
        print(f"Error checking profile: {e}")
        return

    # 4. Test Trip Verification (Valid Reference - PNR)
    verify_url = f"{BASE_URL}/trips/verify"
    verify_data = {
        "reference_number": "PNR1002030"  # Seeded manifest reference
    }
    print(f"\n4. POST {verify_url} (PNR verification)")
    try:
        res = requests.post(verify_url, json=verify_data, headers=headers)
        print(f"Status Code: {res.status_code}")
        verify_res = res.json()
        print(f"Response: {verify_res}")
        assert res.status_code == 200, "Trip verification failed"
        trip_id = verify_res["trip_id"]
    except Exception as e:
        print(f"Error during PNR verification: {e}")
        return

    # 5. Test Trip Verification (Invalid Reference)
    verify_data_invalid = {
        "reference_number": "INVALID_REF_123"
    }
    print(f"\n5. POST {verify_url} (Invalid verification)")
    try:
        res = requests.post(verify_url, json=verify_data_invalid, headers=headers)
        print(f"Status Code: {res.status_code}")
        print(f"Response (should be 404): {res.json()}")
        assert res.status_code == 404, "Invalid reference did not return 404"
    except Exception as e:
        print(f"Error during invalid verification check: {e}")
        return

    # 6. Test Dashboard Data (For Verified Trip)
    dashboard_url = f"{BASE_URL}/trips/{trip_id}/passenger-dashboard"
    print(f"\n6. GET {dashboard_url}")
    try:
        res = requests.get(dashboard_url, headers=headers)
        print(f"Status Code: {res.status_code}")
        dashboard_res = res.json()
        print(f"Response: {dashboard_res}")
        assert res.status_code == 200, "Dashboard fetch failed"
        assert "driver_safety_status" in dashboard_res
        assert "current_speed" in dashboard_res
        assert "last_updated" in dashboard_res
    except Exception as e:
        print(f"Error during dashboard fetch: {e}")
        return

    print("\n=== ALL PASSENGER API TESTS PASSED SUCCESSFULLY! ===")

if __name__ == "__main__":
    run_tests()
