from datetime import datetime, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr
from supabase import Client

from database import get_db
from backend_config import settings
from routes.auth import get_password_hash, verify_password, create_access_token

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
def get_current_passenger(token: str = Depends(oauth2_scheme), db: Client = Depends(get_db)) -> dict:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate passenger credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=["HS256"])
        passenger_id: str = payload.get("sub")
        if passenger_id is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    try:
        response = db.table("passengers").select("id, name, email, created_at").eq("id", passenger_id).execute()
        if not response.data or len(response.data) == 0:
            raise credentials_exception
        return response.data[0]
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database lookup failed: {str(e)}"
        )


@router.post("/register", response_model=PassengerResponse, status_code=status.HTTP_201_CREATED)
def register(data: PassengerRegister, db: Client = Depends(get_db)):
    # 1. Check if email already exists
    try:
        existing = db.table("passengers").select("id").eq("email", data.email).execute()
        if existing.data and len(existing.data) > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email is already registered"
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database query failed: {str(e)}"
        )

    # 2. Hash password and insert
    hashed_pwd = get_password_hash(data.password)
    new_passenger = {
        "name": data.name,
        "email": data.email,
        "password_hash": hashed_pwd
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
    # 1. Lookup passenger by email
    try:
        res = db.table("passengers").select("*").eq("email", login_data.email).execute()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database query failed: {str(e)}"
        )

    if not res.data or len(res.data) == 0:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    passenger = res.data[0]

    # 2. Verify hashed password
    if not verify_password(login_data.password, passenger["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 3. Create access token
    access_token = create_access_token(data={"sub": passenger["id"], "email": passenger["email"]})
    return Token(
        access_token=access_token,
        token_type="bearer",
        passenger_id=passenger["id"],
        name=passenger["name"]
    )


@router.get("/me", response_model=PassengerResponse)
def get_me(current_passenger: dict = Depends(get_current_passenger)):
    return PassengerResponse(
        id=current_passenger["id"],
        name=current_passenger["name"],
        email=current_passenger["email"],
        created_at=current_passenger["created_at"]
    )
