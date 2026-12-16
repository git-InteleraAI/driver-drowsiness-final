from datetime import datetime, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr
from supabase import Client

from database import get_db
from backend_config import settings

router = APIRouter(prefix="/auth/passenger", tags=["Passenger Authentication"])

# Specify oauth2 token URL specifically for passengers
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/passenger/login")

# Pydantic Schemas
class PassengerRegister(BaseModel):
    name: str
    email: EmailStr
    password: str

class PassengerLogin(BaseModel):
    email: EmailStr
    password: str

class Token(BaseModel):
    access_token: str
    token_type: str
    passenger_id: str
    name: str

class PassengerResponse(BaseModel):
    id: str
    name: str
    email: str
    created_at: str


# Authentication Dependency for Passenger
# Authentication Dependency for Passenger
def get_current_passenger(token: str = Depends(oauth2_scheme), db: Client = Depends(get_db)) -> dict:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate passenger credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    
    try:
        # 1. Cryptographically verify the token with Supabase
        auth_user = db.auth.get_user(token)
        if not auth_user or not auth_user.user:
            raise credentials_exception
            
        user_data = auth_user.user
        
        # 2. Extract passenger details directly from the verified token
        # This completely bypasses the RLS blocking issue on the public table
        return {
            "id": user_data.id,
            "email": user_data.email,
            "name": user_data.user_metadata.get("full_name", "Passenger"),
            "created_at": str(user_data.created_at)
        }
        
    except Exception as e:
        print(f"[Auth Error] {e}") # Helpful for debugging your terminal
        raise credentials_exception


@router.post("/register", response_model=PassengerResponse, status_code=status.HTTP_201_CREATED)
def register(data: PassengerRegister, db: Client = Depends(get_db)):
    # 1. Register with Supabase Auth
    try:
        auth_res = db.auth.sign_up({
            "email": data.email, 
            "password": data.password,
            "options": {"data": {"full_name": data.name}}
        })
        if not auth_res.user:
            raise HTTPException(status_code=400, detail="Registration failed in Auth")
        user_id = auth_res.user.id
    except Exception as e:
        if "already registered" in str(e).lower() or "User already exists" in str(e):
             raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email is already registered")
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Auth failed: {str(e)}")

    # 2. Insert into passengers table
    new_passenger = {
        "id": user_id,
        "name": data.name,
        "email": data.email,
        "password_hash": "managed-by-supabase-auth"
    }

    try:
        insert_res = db.table("passengers").insert(new_passenger).execute()
        if not insert_res.data or len(insert_res.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create passenger record"
            )
        p_record = insert_res.data[0]
        return PassengerResponse(
            id=p_record["id"],
            name=p_record["name"],
            email=p_record["email"],
            created_at=p_record["created_at"]
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Registration failed: {str(e)}"
        )


@router.post("/login", response_model=Token)
def login(login_data: PassengerLogin, db: Client = Depends(get_db)):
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

    # 2. Fetch passenger record to get the name
    passenger_res = db.table("passengers").select("name").eq("id", auth_res.user.id).execute()
    p_name = passenger_res.data[0]["name"] if passenger_res.data and len(passenger_res.data) > 0 else "Passenger"

    return Token(
        access_token=auth_res.session.access_token,
        token_type="bearer",
        passenger_id=auth_res.user.id,
        name=p_name
    )


@router.get("/me", response_model=PassengerResponse)
def get_me(current_passenger: dict = Depends(get_current_passenger)):
    return PassengerResponse(
        id=current_passenger["id"],
        name=current_passenger["name"],
        email=current_passenger["email"],
        created_at=current_passenger["created_at"]
    )