from datetime import datetime, timedelta
from typing import Optional
import bcrypt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr
from supabase import Client

from database import get_db
from backend_config import settings

router = APIRouter(prefix="/auth", tags=["Authentication"])

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/login")

# Pydantic Schemas
class DriverRegister(BaseModel):
    email: EmailStr
    password: str
    full_name: str

class DriverLogin(BaseModel):
    email: EmailStr
    password: str

class Token(BaseModel):
    access_token: str
    token_type: str
    driver_id: str
    full_name: str

class DriverResponse(BaseModel):
    id: str
    email: str
    full_name: str
    created_at: str


# Removed legacy password helpers (bcrypt, jose)


# Authentication Dependency
def get_current_driver(token: str = Depends(oauth2_scheme), db: Client = Depends(get_db)) -> dict:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        auth_user = db.auth.get_user(token)
        if not auth_user or not auth_user.user:
            raise credentials_exception
        driver_id = auth_user.user.id
    except Exception:
        raise credentials_exception

    # Query driver in Supabase
    try:
        response = db.table("drivers").select("id, email, full_name, created_at").eq("id", driver_id).execute()
        if not response.data or len(response.data) == 0:
            raise credentials_exception
        return response.data[0]
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database lookup failed: {str(e)}"
        )


# API Endpoints
@router.post("/register", response_model=DriverResponse, status_code=status.HTTP_201_CREATED)
def register(driver_data: DriverRegister, db: Client = Depends(get_db)):
    # 1. Register with Supabase Auth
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
        if "already registered" in str(e).lower() or "User already exists" in str(e):
             raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email is already registered")
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Auth failed: {str(e)}")

    # 2. Insert into drivers table
    new_driver = {
        "id": user_id,
        "email": driver_data.email,
        "password_hash": "managed-by-supabase-auth",
        "full_name": driver_data.full_name
    }

    try:
        insert_res = db.table("drivers").insert(new_driver).execute()
        if not insert_res.data or len(insert_res.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create driver record"
            )
        driver_record = insert_res.data[0]
        return DriverResponse(
            id=driver_record["id"],
            email=driver_record["email"],
            full_name=driver_record["full_name"],
            created_at=driver_record["created_at"]
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Registration failed: {str(e)}"
        )


@router.post("/login", response_model=Token)
def login(login_data: DriverLogin, db: Client = Depends(get_db)):
    # 1. Sign in with Supabase Auth
    try:
        auth_res = db.auth.sign_in_with_password({
            "email": login_data.email, 
            "password": login_data.password
        })
        if not auth_res.session:
             raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid credentials",
                headers={"WWW-Authenticate": "Bearer"},
            )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 2. Fetch driver record to get the name
    driver_res = db.table("drivers").select("full_name").eq("id", auth_res.user.id).execute()
    d_name = driver_res.data[0]["full_name"] if driver_res.data and len(driver_res.data) > 0 else "Driver"

    return Token(
        access_token=auth_res.session.access_token,
        token_type="bearer",
        driver_id=auth_res.user.id,
        full_name=d_name
    )


@router.get("/me", response_model=DriverResponse)
def get_me(current_driver: dict = Depends(get_current_driver)):
    return DriverResponse(
        id=current_driver["id"],
        email=current_driver["email"],
        full_name=current_driver["full_name"],
        created_at=current_driver["created_at"]
    )
