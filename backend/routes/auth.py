from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel, EmailStr
from supabase import Client

from database import get_db

router = APIRouter(prefix="/auth", tags=["Authentication"])
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/login")

# ==========================================
# PYDANTIC SCHEMAS
# ==========================================

class DriverRegister(BaseModel):
    email: EmailStr
    password: str
    full_name: str

class DriverLogin(BaseModel):
    email: EmailStr
    password: str

class DriverToken(BaseModel):
    access_token: str
    token_type: str
    driver_id: str
    full_name: str

class DriverResponse(BaseModel):
    id: str
    email: str
    full_name: str
    created_at: str

class PassengerRegister(BaseModel):
    email: EmailStr
    password: str
    name: str

class PassengerLogin(BaseModel):
    email: EmailStr
    password: str

class PassengerToken(BaseModel):
    access_token: str
    token_type: str
    passenger_id: str
    name: str

class PassengerResponse(BaseModel):
    id: str
    email: str
    name: str
    created_at: str

# ==========================================
# AUTH DEPENDENCIES (STRICT TABLE CHECKS)
# ==========================================

def get_current_driver(token: str = Depends(oauth2_scheme), db: Client = Depends(get_db)) -> dict:
    credentials_exception = HTTPException(status_code=401, detail="Invalid Mail ID or Password")
    try:
        auth_user = db.auth.get_user(token)
        if not auth_user or not auth_user.user:
            raise credentials_exception
        driver_id = auth_user.user.id
    except Exception:
        raise credentials_exception

    # Enforce driver table verification
    response = db.table("drivers").select("id, email, full_name, created_at").eq("id", driver_id).execute()
    if not response.data or len(response.data) == 0:
        raise credentials_exception
    return response.data[0]

def get_current_passenger(token: str = Depends(oauth2_scheme), db: Client = Depends(get_db)) -> dict:
    credentials_exception = HTTPException(status_code=401, detail="Invalid Mail ID or Password")
    try:
        auth_user = db.auth.get_user(token)
        if not auth_user or not auth_user.user:
            raise credentials_exception
        passenger_id = auth_user.user.id
    except Exception:
        raise credentials_exception

    # Enforce passenger table verification
    response = db.table("passengers").select("id, email, name, created_at").eq("id", passenger_id).execute()
    if not response.data or len(response.data) == 0:
        raise credentials_exception
    return response.data[0]

# ==========================================
# DRIVER ENDPOINTS
# ==========================================

@router.post("/register", response_model=DriverResponse, status_code=status.HTTP_201_CREATED)
def register_driver(driver_data: DriverRegister, db: Client = Depends(get_db)):
    try:
        auth_res = db.auth.sign_up({
            "email": driver_data.email, 
            "password": driver_data.password,
            "options": {"data": {"full_name": driver_data.full_name}}
        })
        if not auth_res.user:
            raise HTTPException(status_code=400, detail="Registration failed in Auth")
        user_id = auth_res.user.id
    except Exception as e:
        if "already registered" in str(e).lower() or "user already exists" in str(e).lower():
             raise HTTPException(status_code=400, detail="Email is already registered")
        raise HTTPException(status_code=500, detail=f"Auth failed: {str(e)}")

    new_driver = {
        "id": user_id,
        "email": driver_data.email,
        "password_hash": "managed-by-supabase-auth",
        "full_name": driver_data.full_name
    }
    
    insert_res = db.table("drivers").insert(new_driver).execute()
    if not insert_res.data or len(insert_res.data) == 0:
        raise HTTPException(status_code=500, detail="Failed to create driver record")
    return DriverResponse(**insert_res.data[0])

@router.post("/login", response_model=DriverToken)
def login_driver(login_data: DriverLogin, db: Client = Depends(get_db)):
    try:
        auth_res = db.auth.sign_in_with_password({"email": login_data.email, "password": login_data.password})
        if not auth_res.session:
             raise HTTPException(status_code=401, detail="Invalid Mail ID or Password")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid Mail ID or Password")

    # STRICT CHECK: Verify they exist in the drivers table
    driver_res = db.table("drivers").select("full_name").eq("id", auth_res.user.id).execute()
    
    if not driver_res.data or len(driver_res.data) == 0:
        db.auth.sign_out() # Destroy the cross-app session
        raise HTTPException(status_code=401, detail="Invalid Mail ID or Password")

    return DriverToken(
        access_token=auth_res.session.access_token,
        token_type="bearer",
        driver_id=auth_res.user.id,
        full_name=driver_res.data[0]["full_name"]
    )

@router.get("/me", response_model=DriverResponse)
def get_driver_me(current_driver: dict = Depends(get_current_driver)):
    return DriverResponse(**current_driver)

# ==========================================
# PASSENGER ENDPOINTS
# ==========================================

@router.post("/passenger/register", response_model=PassengerResponse, status_code=status.HTTP_201_CREATED)
def register_passenger(passenger_data: PassengerRegister, db: Client = Depends(get_db)):
    try:
        auth_res = db.auth.sign_up({
            "email": passenger_data.email, 
            "password": passenger_data.password,
            "options": {"data": {"name": passenger_data.name}}
        })
        if not auth_res.user:
            raise HTTPException(status_code=400, detail="Registration failed in Auth")
        user_id = auth_res.user.id
    except Exception as e:
        if "already registered" in str(e).lower() or "user already exists" in str(e).lower():
             raise HTTPException(status_code=400, detail="Email is already registered")
        raise HTTPException(status_code=500, detail=f"Auth failed: {str(e)}")

    new_passenger = {
        "id": user_id,
        "email": passenger_data.email,
        "password_hash": "managed-by-supabase-auth",
        "name": passenger_data.name
    }
    
    insert_res = db.table("passengers").insert(new_passenger).execute()
    if not insert_res.data or len(insert_res.data) == 0:
        raise HTTPException(status_code=500, detail="Failed to create passenger record")
    return PassengerResponse(**insert_res.data[0])

@router.post("/passenger/login", response_model=PassengerToken)
def login_passenger(login_data: PassengerLogin, db: Client = Depends(get_db)):
    try:
        auth_res = db.auth.sign_in_with_password({"email": login_data.email, "password": login_data.password})
        if not auth_res.session:
             raise HTTPException(status_code=401, detail="Invalid Mail ID or Password")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid Mail ID or Password")

    # STRICT CHECK: Verify they exist in the passengers table
    passenger_res = db.table("passengers").select("name").eq("id", auth_res.user.id).execute()
    
    if not passenger_res.data or len(passenger_res.data) == 0:
        db.auth.sign_out() # Destroy the cross-app session
        raise HTTPException(status_code=401, detail="Invalid Mail ID or Password")

    return PassengerToken(
        access_token=auth_res.session.access_token,
        token_type="bearer",
        passenger_id=auth_res.user.id,
        name=passenger_res.data[0]["name"]
    )

@router.get("/passenger/me", response_model=PassengerResponse)
def get_passenger_me(current_passenger: dict = Depends(get_current_passenger)):
    return PassengerResponse(**current_passenger)